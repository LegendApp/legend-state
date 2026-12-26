import { observable } from '../src/observable';
import { syncedSupabase } from '../src/sync-plugins/supabase';
import { syncState } from '../src/syncState';
import { ObservablePersistLocalStorage, getPersistName, promiseTimeout } from './testglobals';

type Item = {
    id: string;
    text: string;
};

function createRealtimeClient() {
    let onPostgresChange: ((payload: any) => void) | undefined;
    const channel = {
        on: (_type: string, _filter: object, callback: (payload: any) => void) => {
            onPostgresChange = callback;
            return channel;
        },
        subscribe: () => channel,
        unsubscribe: () => {},
    };
    const client = {
        channel: () => channel,
    };

    return {
        client,
        emit: (payload: any) => onPostgresChange!(payload),
    };
}

describe('syncedSupabase', () => {
    test('a child set activates sync without an existing observer', async () => {
        const created: Item[] = [];
        const obs$ = observable<Record<string, Item>>(
            syncedSupabase({
                supabase: {} as any,
                collection: 'items' as any,
                actions: ['create'],
                create: async (input) => {
                    created.push(input as Item);
                    return { data: input, error: null } as any;
                },
            }),
        );

        obs$.one.set({ id: 'one', text: 'created' });
        await promiseTimeout(1);

        expect(created).toEqual([{ id: 'one', text: 'created' }]);
        expect(syncState(obs$).numPendingSets.get()).toEqual(0);
    });

    test('changesSince all replaces rows omitted from a later full list', async () => {
        let rows: Item[] = [
            { id: '1', text: 'one' },
            { id: '2', text: 'two' },
        ];
        const obs$ = observable<Record<string, Item>>(
            syncedSupabase({
                supabase: {} as any,
                collection: 'items' as any,
                changesSince: 'all',
                actions: ['read'],
                list: async () => ({ data: rows, error: null }) as any,
            }),
        );
        const dispose = obs$.onChange(() => {});

        obs$.get();
        await promiseTimeout(1);
        expect(obs$.get()).toEqual({
            1: { id: '1', text: 'one' },
            2: { id: '2', text: 'two' },
        });

        rows = [{ id: '1', text: 'one' }];
        await syncState(obs$).sync();
        await promiseTimeout(1);

        expect(obs$.get()).toEqual({
            1: { id: '1', text: 'one' },
        });
        dispose();
    });

    test('realtime delete merges into changesSince all state', async () => {
        const realtime = createRealtimeClient();
        const rows: Item[] = [
            { id: '1', text: 'one' },
            { id: '2', text: 'two' },
        ];
        const obs$ = observable<Record<string, Item>>(
            syncedSupabase({
                supabase: realtime.client as any,
                collection: 'items' as any,
                changesSince: 'all',
                mode: 'set',
                actions: ['read'],
                realtime: true,
                list: async () => ({ data: rows, error: null }) as any,
            }),
        );

        obs$.get();
        await promiseTimeout(1);

        realtime.emit({
            eventType: 'DELETE',
            old: { id: '1', text: 'one' },
        });
        await promiseTimeout(1);

        expect(obs$.get()).toEqual({
            2: { id: '2', text: 'two' },
        });
    });

    test('realtime update applies to a local row without updated_at', async () => {
        const realtime = createRealtimeClient();
        type Row = Item & { created_at?: string; updated_at?: string };
        const obs$ = observable<Record<string, Row>>(
            syncedSupabase({
                supabase: realtime.client as any,
                collection: 'items' as any,
                actions: ['read'],
                realtime: true,
                fieldCreatedAt: 'created_at',
                fieldUpdatedAt: 'updated_at',
                list: async () =>
                    ({ data: [{ id: '1', text: 'one', created_at: '2024-01-01T00:00:00.000Z' }], error: null }) as any,
            }),
        );

        obs$.get();
        await promiseTimeout(1);

        realtime.emit({
            eventType: 'UPDATE',
            new: {
                id: '1',
                text: 'updated',
                created_at: '2024-01-01T00:00:00.000Z',
                updated_at: '2024-02-01T00:00:00.000Z',
            },
        });
        await promiseTimeout(1);

        expect(obs$['1'].text.get()).toEqual('updated');
    });
});

describe('changesSince last-sync timestamps', () => {
    type Row = { id: string; text: string; updated_at: string };

    // Postgres compares timestamps in microseconds, but a Date only has milliseconds
    const toMicroseconds = (timestamp: string) =>
        Date.parse(timestamp) * 1000 + +(/\.\d{3}(\d+)/.exec(timestamp)?.[1] ?? '').padEnd(3, '0');

    const createTable = (rows: Row[]) => {
        const fetched: string[][] = [];
        const client = {
            from: () => ({
                select: () => {
                    let result = rows;
                    const query = {
                        gt: (_column: string, since: string) => {
                            result = rows.filter((row) => toMicroseconds(row.updated_at) > toMicroseconds(since));
                            return query;
                        },
                        then: (resolve: (value: any) => void) => {
                            fetched.push(result.map((row) => row.id));
                            resolve({ data: result.map((row) => ({ ...row })), error: null });
                        },
                    };
                    return query;
                },
            }),
        };
        return { client, fetched };
    };

    const createSynced = (client: object, options?: object) =>
        observable<any>(
            syncedSupabase({
                supabase: client as any,
                collection: 'items' as any,
                actions: ['read'],
                changesSince: 'last-sync',
                fieldCreatedAt: 'created_at',
                fieldUpdatedAt: 'updated_at',
                fieldDeleted: 'deleted',
                persist: { name: getPersistName(), plugin: ObservablePersistLocalStorage },
                ...options,
            } as any),
        );

    for (const as of ['object', 'array', 'Map', 'value'] as const) {
        test(`does not fetch the newest row again (as: ${as})`, async () => {
            const { client, fetched } = createTable([
                { id: '1', text: 'one', updated_at: '2025-04-06T06:35:17.307037+00:00' },
            ]);
            const obs$ = createSynced(client, { as });
            obs$.get();
            await promiseTimeout(1);
            await syncState(obs$).sync();

            expect(fetched).toEqual([['1'], []]);
        });
    }

    test('does not fetch the newest row again after a restart', async () => {
        const { client, fetched } = createTable([
            { id: '1', text: 'one', updated_at: '2025-04-06T06:35:17.307037+00:00' },
        ]);
        const persist = { name: getPersistName(), plugin: ObservablePersistLocalStorage };
        createSynced(client, { persist }).get();
        await promiseTimeout(10);
        const obs$ = createSynced(client, { persist });
        obs$.get();
        await promiseTimeout(10);

        expect(fetched).toEqual([['1'], []]);
        expect(obs$['1'].text.get()).toEqual('one');
    });

    test('fetches a row that changed later in the same millisecond', async () => {
        const rows = [
            { id: '1', text: 'one', updated_at: '2025-04-06T06:35:17.307037+00:00' },
            { id: '2', text: 'two', updated_at: '2025-04-06T06:35:17.3075+00:00' },
        ];
        const { client, fetched } = createTable(rows);
        const obs$ = createSynced(client);
        obs$.get();
        await promiseTimeout(1);
        rows.push({ id: '3', text: 'three', updated_at: '2025-04-06T06:35:17.307501+00:00' });
        await syncState(obs$).sync();

        expect(fetched).toEqual([['1', '2'], ['3']]);
        expect(Object.keys(obs$.get())).toEqual(['1', '2', '3']);
    });

    test('uses the last sync time when the local rows have no matching timestamp', async () => {
        const { client, fetched } = createTable([
            { id: '1', text: 'one', updated_at: '2025-04-06T06:35:17.307037+00:00' },
        ]);
        const obs$ = createSynced(client, {
            transform: { load: ({ id, text }: Row) => ({ id, text }) },
        });
        obs$.get();
        await promiseTimeout(1);
        await syncState(obs$).sync();

        expect(fetched).toEqual([['1'], ['1']]);
    });
});
