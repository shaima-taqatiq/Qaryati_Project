// Run: node -r ts-node/register/transpile-only --test test/live/landmark-delete.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { withLandmarkDatabase } = require('./landmark-fixture.cjs');

void test('Landmark DELETE over HTTP with isolated PostgreSQL', async t => {
  await withLandmarkDatabase(async ({ sql, http, accounts, list, initial }) => {
    async function create() {
      const res = await http('POST', list, accounts.EDITOR.token, initial);
      assert.equal(res.status, 201);
      return res.body;
    }
    const path = row => list + '/' + row.id;
    const read = row => http('GET', path(row), accounts.ADMIN.token);
    const remove = (row, tag) => http('DELETE', path(row) + '?version=' + row.version, accounts.ADMIN.token, undefined, tag);
    const put = row => http('PUT', path(row), accounts.EDITOR.token, { ...initial, name: 'Updated', version: row.version }, 'put');
    const logs = async row => (await sql("SELECT * FROM audit_log WHERE entity_type='Landmark' AND entity_id=$1 ORDER BY id", [row.id])).rows;
    const stored = async row => (await sql('SELECT to_jsonb(l) AS snapshot FROM landmark l WHERE id=$1', [row.id])).rows;
    async function checkDeleted(row, tag) {
      assert.deepEqual(await stored(row), []);
      assert.equal((await read(row)).status, 404);
      const entries = await logs(row);
      assert.deepEqual(entries.map(e => e.action), ['CREATE', 'DELETE']);
      const log = entries[1];
      assert.deepEqual(log.old_value, row);
      assert.equal(log.new_value, null);
      assert.equal(Number(log.user_id), accounts.ADMIN.id);
      assert.equal(log.request_id, tag);
    }

    await t.test('hard delete preserves the citation, village, users and audit history', async () => {
      const row = await create();
      await sql("UPDATE landmark SET data_status='VERIFIED', verified_by=$1, verified_at=now() WHERE id=$2", [accounts.VERIFIER.id, row.id]);
      const before = await read(row);
      assert.equal(before.status, 200);
      const related = () => sql(`SELECT
        (SELECT to_jsonb(v) FROM village v WHERE id=$1) AS village,
        (SELECT to_jsonb(s) FROM source s WHERE id=$2) AS source,
        (SELECT array_agg(id ORDER BY id) FROM app_user WHERE id=ANY($3::bigint[])) AS users`,
        [row.villageId, row.sourceId, [row.createdBy, before.body.verifiedBy, accounts.ADMIN.id]]);
      const refs = (await related()).rows;
      assert.ok(refs[0].village && refs[0].source);
      assert.equal(refs[0].users.length, 3);
      const deleted = await remove(row, 'hard-delete');
      assert.equal(deleted.status, 204);
      assert.equal(deleted.body, '');
      assert.equal((await remove(row, 'repeat')).status, 404);
      await checkDeleted(before.body, 'hard-delete');
      assert.deepEqual((await related()).rows, refs);
    });

    // Queue writers in a known order and prove both reached PostgreSQL before releasing the row.
    async function compete(row, operations) {
      const pending = [];
      await sql('BEGIN');
      try {
        await sql('SELECT id FROM landmark WHERE id=$1 FOR UPDATE', [row.id]);
        for (const operation of operations) {
          pending.push(operation());
          let waiting = 0;
          for (let attempt = 0; attempt < 160; attempt++) {
            await sql('SELECT pg_stat_clear_snapshot()');
            const activity = await sql(`SELECT count(*) AS n FROM pg_stat_activity
              WHERE datname=current_database() AND wait_event_type='Lock' AND query ~* '^(DELETE|UPDATE) '`);
            waiting = Number(activity.rows[0].n);
            if (waiting === pending.length) break;
            await delay(25);
          }
          assert.equal(waiting, pending.length, 'expected HTTP writers waiting on the row');
        }
      } finally {
        await sql('ROLLBACK');
        await Promise.allSettled(pending);
      }
      return Promise.all(pending);
    }

    await t.test('two competing deletes produce one deletion and one audit', async () => {
      const row = await create();
      const results = await compete(row, [() => remove(row, 'first'), () => remove(row, 'second')]);
      assert.deepEqual(results.map(r => r.status), [204, 404]);
      await checkDeleted(row, 'first');
    });

    for (const first of ['PUT', 'DELETE']) {
      await t.test(first + ' wins against a competing writer', async () => {
        const row = await create();
        const edit = () => put(row);
        const del = () => remove(row, 'race-delete');
        const results = await compete(row, first === 'PUT' ? [edit, del] : [del, edit]);
        if (first === 'DELETE') {
          assert.deepEqual(results.map(r => r.status), [204, 404]);
          await checkDeleted(row, 'race-delete');
        } else {
          assert.deepEqual(results.map(r => r.status), [200, 409]);
          const updated = results[0].body;
          assert.equal(updated.version, row.version + 1);
          assert.equal(updated.name, 'Updated');
          assert.deepEqual((await read(row)).body, updated);
          const entries = await logs(row);
          assert.deepEqual(entries.map(e => e.action), ['CREATE', 'UPDATE']);
          assert.deepEqual(entries[1].old_value, row);
          assert.deepEqual(entries[1].new_value, updated);
        }
      });
    }

    await t.test('audit insert failure restores the complete row and audit history', async () => {
      const row = await create();
      const before = await stored(row);
      const history = await logs(row);
      await sql("ALTER TABLE audit_log ADD CONSTRAINT fail_delete_audit CHECK (action <> 'DELETE' OR request_id <> 'rollback')");
      assert.equal((await remove(row, 'rollback')).status, 500);
      assert.deepEqual(await stored(row), before);
      assert.deepEqual(await logs(row), history);
      assert.deepEqual((await read(row)).body, row);
      assert.equal((await remove(row, 'retry')).status, 204);
      await checkDeleted(row, 'retry');
    });
  });
});
