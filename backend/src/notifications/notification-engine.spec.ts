import { NotificationEngineService } from './notification-engine.service';

type Log = { contractId: string; endDate: string; thresholdDays: number; status: string; id: string; recipients: string[] };

/** In-memory fakes of the TypeORM repositories used by the engine. */
function setup(contracts: any[], settings: any[] = [], mailFails = false) {
  const store: Log[] = [];
  const keyOf = (k: any) => `${k.contractId}|${k.endDate}|${k.thresholdDays}`;
  const logs: any = {
    createQueryBuilder: () => {
      let values: any;
      const qb: any = {
        insert: () => qb,
        values: (v: any) => ((values = v), qb),
        orIgnore: () => qb,
        execute: async () => {
          if (store.some((l) => keyOf(l) === keyOf(values))) return { raw: [], identifiers: [] };
          const row = { ...values, id: `l${store.length}` };
          store.push(row);
          return { raw: [{ id: row.id }], identifiers: [{ id: row.id }] };
        },
      };
      return qb;
    },
    findOneOrFail: async ({ where }: any) => store.find((l) => keyOf(l) === keyOf(where))!,
    update: async (crit: any, patch: any) => {
      const row = typeof crit === 'string' ? store.find((l) => l.id === crit) : store.find((l) => keyOf(l) === keyOf(crit));
      Object.assign(row!, patch);
    },
  };
  const sent: any[] = [];
  const mail: any = {
    send: jest.fn(async (to: string[], m: any) => {
      if (mailFails) throw new Error('smtp down');
      sent.push({ to, m });
    }),
  };
  const svc = new NotificationEngineService(
    { find: async () => contracts } as any,
    { findOne: async ({ where }: any) => settings.find((s) => s.userId === where.userId) ?? null } as any,
    logs,
    {} as any,
    mail,
    { get: () => 'UTC' } as any,
  );
  return { svc, store, sent, mail };
}

const contract = (id: string, endDate: string, extra: any = {}) => ({
  id, title: `C${id}`, counterparty: 'ACME', endDate, responsiblePerson: 'Jan', responsibleEmail: null, ownerId: 'u1', owner: { email: 'Owner@x.pl' }, ...extra,
});

describe('NotificationEngineService.run', () => {
  const today = '2026-06-01';

  it('sends alerts for contracts at 30, 14 and 7 days only', async () => {
    const { svc, sent } = setup([contract('a', '2026-07-01'), contract('b', '2026-06-15'), contract('c', '2026-06-08'), contract('d', '2026-09-01'), contract('e', '2026-05-01')]);
    const r = await svc.run(today);
    expect(r).toMatchObject({ sent: 3, failed: 0 });
    expect(r.checked).toBe(4); // expired contract is not checked
    expect(sent).toHaveLength(3);
    expect(sent[0].to).toEqual(['owner@x.pl']);
  });

  it('does not send duplicates when run twice the same day or later', async () => {
    const { svc, sent } = setup([contract('a', '2026-07-01')]);
    await svc.run(today);
    const again = await svc.run(today);
    const nextDay = await svc.run('2026-06-02'); // 29 days left, still same threshold 30
    expect(sent).toHaveLength(1);
    expect(again.sent).toBe(0);
    expect(nextDay.sent).toBe(0);
  });

  it('sends the next threshold when it is reached', async () => {
    const { svc, sent } = setup([contract('a', '2026-07-01')]);
    await svc.run(today); // 30
    await svc.run('2026-06-17'); // 14
    await svc.run('2026-06-24'); // 7
    expect(sent).toHaveLength(3);
  });

  it('re-notifies when the end date changes', async () => {
    const c = contract('a', '2026-07-01');
    const { svc, sent } = setup([c]);
    await svc.run(today);
    c.endDate = '2026-06-30';
    await svc.run(today);
    expect(sent).toHaveLength(2);
  });

  it('uses configured recipients, responsible e-mail and respects the disabled flag', async () => {
    const withSettings = setup([contract('a', '2026-07-01', { responsibleEmail: 'Boss@x.pl' })], [{ userId: 'u1', enabled: true, recipientEmails: ['x@x.pl'], thresholdDays: [30] }]);
    await withSettings.svc.run(today);
    expect(withSettings.sent[0].to.sort()).toEqual(['boss@x.pl', 'x@x.pl']);

    const disabled = setup([contract('a', '2026-07-01')], [{ userId: 'u1', enabled: false, recipientEmails: [], thresholdDays: [30] }]);
    const r = await disabled.svc.run(today);
    expect(disabled.sent).toHaveLength(0);
    expect(r.skipped).toBe(1);
  });

  it('records failures and retries them on the next run', async () => {
    const failing = setup([contract('a', '2026-07-01')], [], true);
    const r1 = await failing.svc.run(today);
    expect(r1.failed).toBe(1);
    expect(failing.store[0].status).toBe('failed');

    failing.mail.send.mockImplementation(async () => undefined);
    const r2 = await failing.svc.run(today);
    expect(r2.sent).toBe(1);
    expect(failing.store[0].status).toBe('sent');
  });
});
