import 'reflect-metadata';
import { BadRequestException, RequestMethod, ValidationPipe } from '@nestjs/common';
import {
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
  ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants';

import { Role } from '../common/auth/role.enum';
import { ROLES_KEY } from '../common/auth/roles.decorator';
import { BusinessRuleViolationException } from '../common/errors/exceptions/business-rule-violation.exception';
import { ConflictException } from '../common/errors/exceptions/conflict.exception';
import { DataStatus } from '../common/verification/data-status.enum';
import { ParseSafeIdPipe } from '../common/utils/safe-integer';
import { HistoricalEventController } from './controllers/historical-event.controller';
import { HistoricalOverviewController } from './controllers/historical-overview.controller';
import {
  CreateHistoricalEventDto,
  HistoricalEventVersionQueryDto,
  ListHistoricalEventsQueryDto,
  PutHistoricalOverviewDto,
  UpdateHistoricalEventDto,
  UpdateHistoryStatusDto,
} from './dto/history.dto';
import { HistoryPolicy } from './policies/history.policy';

const MAX = Number.MAX_SAFE_INTEGER;
const validation = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
const validate = (metatype: new () => unknown, value: unknown, type: 'body' | 'query' = 'body') =>
  validation.transform(value, { type, metatype });
const meta = <T>(key: string, target: object, name: string): T =>
  Reflect.getMetadata(key, (target as Record<string, object>)[name]) as T;

const READERS = [Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER];
const WRITERS = [Role.ADMIN, Role.EDITOR];
const REVIEWERS = [Role.ADMIN, Role.VERIFIER];

describe('HistoryPolicy', () => {
  it.each([
    [null, null], [1917, null], [null, 1918], [1917, 1917], [-500, 300], [2000, 2026],
  ])('accepts years %s..%s', (from, to) => {
    expect(() => HistoryPolicy.assertYears(from, to, 2026)).not.toThrow();
  });

  it.each([[1950, 1948], [2027, null], [null, 2027], [2000, 2027]])(
    'rejects years %s..%s', (from, to) => {
      expect(() => HistoryPolicy.assertYears(from, to, 2026)).toThrow(BusinessRuleViolationException);
    },
  );

  it('creates only without a version and updates only with the current one', () => {
    expect(() => HistoryPolicy.assertCanCreate(undefined)).not.toThrow();
    expect(() => HistoryPolicy.assertCanCreate(0)).toThrow(ConflictException);
    expect(() => HistoryPolicy.assertVersionForUpdate(3, undefined)).toThrow(ConflictException);
    expect(() => HistoryPolicy.assertVersionForUpdate(3, 2)).toThrow(ConflictException);
    expect(() => HistoryPolicy.assertVersionForUpdate('3' as never, 3)).not.toThrow();
  });

  it('sends edited VERIFIED content back to review (ADR 007)', () => {
    expect(HistoryPolicy.statusAfterEdit(DataStatus.VERIFIED)).toEqual({
      dataStatus: DataStatus.PENDING, verifiedBy: null, verifiedAt: null,
    });
    for (const status of [DataStatus.PENDING, DataStatus.DISPUTED, DataStatus.REJECTED]) {
      expect(HistoryPolicy.statusAfterEdit(status)).toEqual({});
    }
  });

  it('sends an edited REJECTED overview back to review (ADR 007)', () => {
    expect(HistoryPolicy.statusAfterEdit(DataStatus.REJECTED, true)).toEqual({
      dataStatus: DataStatus.PENDING, verifiedBy: null, verifiedAt: null,
    });
    expect(HistoryPolicy.statusAfterEdit(DataStatus.PENDING, true)).toEqual({});
  });

  it('refuses edits of REJECTED content only (ADR 007)', () => {
    expect(() => HistoryPolicy.assertEditable(DataStatus.REJECTED)).toThrow(BusinessRuleViolationException);
    for (const status of [DataStatus.PENDING, DataStatus.DISPUTED, DataStatus.VERIFIED]) {
      expect(() => HistoryPolicy.assertEditable(status)).not.toThrow();
    }
  });

  it('reviews only PENDING or DISPUTED content', () => {
    for (const status of [DataStatus.PENDING, DataStatus.DISPUTED]) {
      expect(() => HistoryPolicy.assertReviewable(status)).not.toThrow();
    }
    for (const status of [DataStatus.VERIFIED, DataStatus.REJECTED]) {
      expect(() => HistoryPolicy.assertReviewable(status)).toThrow(BusinessRuleViolationException);
    }
  });

  it('requires a reviewer other than the creator and the latest editor (string or number ids)', () => {
    expect(() => HistoryPolicy.assertIndependentReviewer('5', '6', '7')).not.toThrow();
    expect(() => HistoryPolicy.assertIndependentReviewer('5', null, '7')).not.toThrow();
    expect(() => HistoryPolicy.assertIndependentReviewer(5 as never, null, '5')).toThrow(BusinessRuleViolationException);
    expect(() => HistoryPolicy.assertIndependentReviewer('5', 7 as never, '7')).toThrow(BusinessRuleViolationException);
    expect(() => HistoryPolicy.assertIndependentReviewer(null, null, '7')).not.toThrow();
  });
});

describe('History DTOs', () => {
  describe('PutHistoricalOverviewDto', () => {
    it('trims the overview and accepts an optional version', async () => {
      await expect(validate(PutHistoricalOverviewDto, { overview: '  Text  ', sourceId: 1 }))
        .resolves.toMatchObject({ overview: 'Text', sourceId: 1 });
      await expect(validate(PutHistoricalOverviewDto, { overview: 'Text', sourceId: 1, version: 0 }))
        .resolves.toMatchObject({ version: 0 });
    });

    it('accepts the decimal-string sourceId that GET returns', async () => {
      await expect(validate(PutHistoricalOverviewDto, { overview: 'Text', sourceId: '10' }))
        .resolves.toMatchObject({ sourceId: 10 });
    });

    it('keeps the version a strict JSON integer', async () => {
      await expect(validate(PutHistoricalOverviewDto, { overview: 'Text', sourceId: 1, version: '0' }))
        .rejects.toBeInstanceOf(BadRequestException);
    });

    it.each([
      ['blank overview', { overview: '   ', sourceId: 1 }],
      ['missing source', { overview: 'Text' }],
      ['zero source', { overview: 'Text', sourceId: 0 }],
      ['non-decimal string source', { overview: 'Text', sourceId: '0x10' }],
      ['exponent string source', { overview: 'Text', sourceId: '1e2' }],
      ['lossy string source', { overview: 'Text', sourceId: '9007199254740993' }],
      ['unsafe source', { overview: 'Text', sourceId: MAX + 1 }],
      ['negative version', { overview: 'Text', sourceId: 1, version: -1 }],
      ['too long overview', { overview: 'x'.repeat(20001), sourceId: 1 }],
      ['status in body', { overview: 'Text', sourceId: 1, dataStatus: 'VERIFIED' }],
    ])('rejects %s', async (_name, value) => {
      await expect(validate(PutHistoricalOverviewDto, value)).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('CreateHistoricalEventDto / UpdateHistoricalEventDto', () => {
    const base = { title: 'Battle', sourceId: 1 };

    it('accepts negative (BCE) and missing years', async () => {
      await expect(validate(CreateHistoricalEventDto, { ...base, yearFrom: -300, yearTo: 100 }))
        .resolves.toMatchObject({ yearFrom: -300, yearTo: 100 });
      await expect(validate(CreateHistoricalEventDto, base)).resolves.toMatchObject(base);
    });

    it('accepts the decimal-string sourceId that GET returns', async () => {
      await expect(validate(CreateHistoricalEventDto, { title: 'Battle', sourceId: '10' }))
        .resolves.toMatchObject({ sourceId: 10 });
      await expect(validate(CreateHistoricalEventDto, { title: 'Battle', sourceId: '0x10' }))
        .rejects.toBeInstanceOf(BadRequestException);
    });

    it.each([
      ['fractional year', { yearFrom: 1917.5 }],
      ['string year', { yearFrom: '1917' }],
      ['year beyond INTEGER', { yearTo: 2147483648 }],
      ['year below INTEGER', { yearFrom: -2147483649 }],
      ['blank title', { title: '  ' }],
      ['too long title', { title: 'x'.repeat(201) }],
      ['missing source', { sourceId: undefined }],
      ['created_by in body', { createdBy: 1 }],
    ])('rejects %s', async (_name, over) => {
      await expect(validate(CreateHistoricalEventDto, { ...base, ...over })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('requires a version on replace', async () => {
      await expect(validate(UpdateHistoricalEventDto, { title: 'Battle' })).rejects.toBeInstanceOf(BadRequestException);
      await expect(validate(UpdateHistoricalEventDto, { title: 'Battle', version: 0 })).resolves.toMatchObject({ version: 0 });
    });

    it('rejects sourceId on replace: the source is fixed at creation', async () => {
      await expect(validate(UpdateHistoricalEventDto, { title: 'Battle', version: 0, sourceId: 1 }))
        .rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('UpdateHistoryStatusDto', () => {
    it('accepts VERIFIED without a reason and REJECTED with a trimmed reason', async () => {
      await expect(validate(UpdateHistoryStatusDto, { status: 'VERIFIED', version: 1 })).resolves.toMatchObject({ status: 'VERIFIED' });
      await expect(validate(UpdateHistoryStatusDto, { status: 'REJECTED', version: 1, reason: '  wrong source ' }))
        .resolves.toMatchObject({ reason: 'wrong source' });
    });

    it.each([
      ['REJECTED without a reason', { status: 'REJECTED', version: 1 }],
      ['a blank reason', { status: 'REJECTED', version: 1, reason: '   ' }],
      ['a blank reason on VERIFIED', { status: 'VERIFIED', version: 1, reason: ' ' }],
      ['a reason over 1000 characters', { status: 'REJECTED', version: 1, reason: 'x'.repeat(1001) }],
      ['PENDING', { status: 'PENDING', version: 1 }],
      ['DISPUTED', { status: 'DISPUTED', version: 1 }],
      ['a missing version', { status: 'VERIFIED' }],
      ['a negative version', { status: 'VERIFIED', version: -1 }],
      ['an unknown field', { status: 'VERIFIED', version: 1, verifiedBy: 2 }],
    ])('rejects %s', async (_name, value) => {
      await expect(validate(UpdateHistoryStatusDto, value)).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('query DTOs', () => {
    it('parses pagination exactly and keeps defaults', async () => {
      await expect(validate(ListHistoricalEventsQueryDto, {}, 'query')).resolves.toMatchObject({ page: 1, size: 20 });
      await expect(validate(ListHistoricalEventsQueryDto, { page: '2', size: '100' }, 'query'))
        .resolves.toMatchObject({ page: 2, size: 100 });
    });

    it.each(['0', '-1', '1.5', '', '9007199254740993'])('rejects pagination %s', async (value) => {
      for (const field of ['page', 'size']) {
        await expect(validate(ListHistoricalEventsQueryDto, { [field]: value }, 'query'))
          .rejects.toBeInstanceOf(BadRequestException);
      }
    });

    it('rejects size above 100 and an unsupported sort', async () => {
      await expect(validate(ListHistoricalEventsQueryDto, { size: '101' }, 'query')).rejects.toBeInstanceOf(BadRequestException);
      await expect(validate(ListHistoricalEventsQueryDto, { sort: 'title' }, 'query')).rejects.toBeInstanceOf(BadRequestException);
    });

    it('requires an exact delete version', async () => {
      await expect(validate(HistoricalEventVersionQueryDto, { version: '3' }, 'query')).resolves.toMatchObject({ version: 3 });
      for (const version of [undefined, '-1', '1.5', '9007199254740993']) {
        await expect(validate(HistoricalEventVersionQueryDto, { version }, 'query')).rejects.toBeInstanceOf(BadRequestException);
      }
    });
  });
});

describe('History controllers', () => {
  const methodsOf = (proto: object) =>
    Object.getOwnPropertyNames(proto)
      .filter((name) => name !== 'constructor')
      .map((name) => [name, meta<number>(METHOD_METADATA, proto, name)]);

  it('mounts versioned routes under the village', () => {
    expect(Reflect.getMetadata(PATH_METADATA, HistoricalOverviewController))
      .toBe('api/v1/villages/:villageId/history/overview');
    expect(Reflect.getMetadata(PATH_METADATA, HistoricalEventController))
      .toBe('api/v1/villages/:villageId/history/events');
  });

  it('overview: everyone reads, ADMIN and EDITOR write, ADMIN and VERIFIER review, no DELETE', () => {
    const proto = HistoricalOverviewController.prototype;
    expect(methodsOf(proto)).toEqual([
      ['get', RequestMethod.GET], ['put', RequestMethod.PUT], ['updateStatus', RequestMethod.PATCH],
    ]);
    expect(meta<Role[]>(ROLES_KEY, proto, 'get')).toEqual(READERS);
    expect(meta<Role[]>(ROLES_KEY, proto, 'put')).toEqual(WRITERS);
    expect(meta<Role[]>(ROLES_KEY, proto, 'updateStatus')).toEqual(REVIEWERS);
    expect(meta<string>(PATH_METADATA, proto, 'updateStatus')).toBe('status');
  });

  it('events: everyone reads, ADMIN and EDITOR write, only ADMIN deletes', () => {
    const proto = HistoricalEventController.prototype;
    expect(meta<Role[]>(ROLES_KEY, proto, 'findAll')).toEqual(READERS);
    expect(meta<Role[]>(ROLES_KEY, proto, 'findOne')).toEqual(READERS);
    expect(meta<Role[]>(ROLES_KEY, proto, 'create')).toEqual(WRITERS);
    expect(meta<Role[]>(ROLES_KEY, proto, 'replace')).toEqual(WRITERS);
    expect(meta<Role[]>(ROLES_KEY, proto, 'delete')).toEqual([Role.ADMIN]);
    expect(meta<Role[]>(ROLES_KEY, proto, 'updateStatus')).toEqual(REVIEWERS);
    expect(meta<number>(METHOD_METADATA, proto, 'updateStatus')).toBe(RequestMethod.PATCH);
    expect(meta<string>(PATH_METADATA, proto, 'updateStatus')).toBe(':id/status');
    expect(meta<number>(HTTP_CODE_METADATA, proto, 'delete')).toBe(204);
  });

  it.each([
    [HistoricalOverviewController, 3],
    [HistoricalEventController, 10],
  ])('parses every ID parameter safely on %p', (controller, expected) => {
    let checked = 0;
    for (const method of Object.getOwnPropertyNames(controller.prototype)) {
      const args = Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, method) ?? {};
      for (const arg of Object.values(args) as { data?: string; pipes: unknown[] }[]) {
        if (arg.data === 'id' || arg.data === 'villageId') {
          expect(arg.pipes).toContain(ParseSafeIdPipe);
          checked++;
        }
      }
    }
    expect(checked).toBe(expected);
  });

  it('answers 201 on overview creation and 200 on replacement', async () => {
    for (const created of [true, false]) {
      const response = { status: jest.fn() };
      const service = { put: jest.fn().mockResolvedValue({ created, overview: { version: 1 } }) };
      const controller = new HistoricalOverviewController(service as never);
      const body = await controller.put(1, {} as never, { user: { id: '2' } }, response as never);

      expect(body).toEqual({ version: 1 });
      expect(service.put).toHaveBeenCalledWith(1, {}, '2');
      expect(response.status).toHaveBeenCalledWith(created ? 201 : 200);
    }
  });

  it('passes the authenticated user, never a body field, as the actor', async () => {
    const service = { create: jest.fn(), replace: jest.fn(), delete: jest.fn() };
    const controller = new HistoricalEventController(service as never);
    const request = { user: { id: '4' } };

    await controller.create(1, {} as never, request);
    await controller.replace(1, 2, {} as never, request);
    await controller.delete(1, 2, { version: 3 }, request);

    expect(service.create).toHaveBeenCalledWith(1, {}, '4');
    expect(service.replace).toHaveBeenCalledWith(1, 2, {}, '4');
    expect(service.delete).toHaveBeenCalledWith(1, 2, 3, '4');
  });

  it('passes the authenticated reviewer to both review routes', async () => {
    const overviews = { changeStatus: jest.fn() };
    const events = { changeStatus: jest.fn() };
    const body = { status: 'VERIFIED', version: 2 } as never;

    await new HistoricalOverviewController(overviews as never).updateStatus(1, body, { user: { id: '8' } });
    await new HistoricalEventController(events as never).updateStatus(1, 5, body, { user: { id: '8' } });

    expect(overviews.changeStatus).toHaveBeenCalledWith(1, body, '8');
    expect(events.changeStatus).toHaveBeenCalledWith(1, 5, body, '8');
  });
});
