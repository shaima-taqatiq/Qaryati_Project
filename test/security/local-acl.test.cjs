
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  assertPrivateDirectory,
} = require('../../scripts/local-runtime/runtime.cjs');

function owned(action) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'qaryati-acl-'),
  );

  try {
    action(directory);
  } finally {
    const real = fs.realpathSync(directory);
    assert.equal(
      path.dirname(real).toLowerCase(),
      fs.realpathSync(os.tmpdir()).toLowerCase(),
    );
    assert(path.basename(real).startsWith('qaryati-acl-'));
    fs.rmSync(real, { recursive: true });
  }
}

test('native ACL check accepts a protected current-user-only directory', () =>
  owned(directory => {
    const target = directory.replaceAll("'", "''");

    const script = `
      $ErrorActionPreference = 'Stop'
      $sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
      $acl = [System.Security.AccessControl.DirectorySecurity]::new()
      $acl.SetAccessRuleProtection($true, $false)
      $rule = [System.Security.AccessControl.FileSystemAccessRule]::new(
        $sid,
        'FullControl',
        'ContainerInherit,ObjectInherit',
        'None',
        'Allow'
      )
      $acl.AddAccessRule($rule)
      [System.IO.Directory]::SetAccessControl('${target}', $acl)
    `;

    const narrowed = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(script, 'utf16le').toString('base64'),
      ],
      { encoding: 'utf8', windowsHide: true },
    );

    assert.equal(narrowed.status, 0, narrowed.stderr);
    assert.doesNotThrow(() => assertPrivateDirectory(directory));
  }));

test('native ACL check rejects inherited directory permissions without changing them', () =>
  owned(directory => {
    const before = spawnSync('icacls.exe', [directory], {
      windowsHide: true,
      encoding: 'utf8',
    });

    assert.equal(before.status, 0);
    assert.throws(() => assertPrivateDirectory(directory));

    const after = spawnSync('icacls.exe', [directory], {
      windowsHide: true,
      encoding: 'utf8',
    });

    assert.equal(after.status, 0);
    assert.equal(after.stdout, before.stdout);
  }));
