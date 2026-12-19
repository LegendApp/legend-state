import { observable } from '../src/observable';
import { observablePersistAsyncStorage } from '../src/persist-plugins/async-storage';
import { syncObservable } from '../src/sync/syncObservable';
import { synced } from '../src/sync/synced';
import { syncState } from '../src/syncState';
import { ObservablePersistLocalStorage, getPersistName, promiseTimeout } from './testglobals';

function createAsyncStorage(entries: [string, string][] = []) {
    const store = new Map<string, string>(entries);
    return {
        store,
        AsyncStorage: {
            getAllKeys: async () => Array.from(store.keys()),
            multiGet: async (keys: string[]) => keys.map((key) => [key, store.get(key) ?? null]),
            setItem: async (key: string, value: string) => void store.set(key, value),
            removeItem: async (key: string) => void store.delete(key),
        } as any,
    };
}

describe('AsyncStorage empty tables (#416)', () => {
    test.each([true, false])('getTable returns init for a missing table (preload=%s)', async (preload) => {
        const { AsyncStorage } = createAsyncStorage();
        const plugin = observablePersistAsyncStorage({ AsyncStorage, preload });
        await plugin.initialize({});
        await plugin.loadTable('missing');
        expect(plugin.getTable('missing', undefined as any)).toBeUndefined();
        expect(plugin.getTable('missing', { a: 1 })).toEqual({ a: 1 });
        expect(plugin.getMetadata('missing')).toEqual({});
    });

    test('an empty table loads as undefined, like localStorage', async () => {
        const { AsyncStorage } = createAsyncStorage();
        const asyncObs$ = observable<Record<string, string>>();
        syncObservable(
            asyncObs$,
            synced({ persist: { name: getPersistName(), plugin: observablePersistAsyncStorage({ AsyncStorage }) } }),
        );
        const localObs$ = observable<Record<string, string>>();
        syncObservable(
            localObs$,
            synced({ persist: { name: getPersistName(), plugin: ObservablePersistLocalStorage } }),
        );
        await promiseTimeout(1);

        expect(asyncObs$.get()).toBeUndefined();
        expect(localObs$.get()).toBeUndefined();
    });

    test('a saved table still loads its value', async () => {
        const name = getPersistName();
        const { AsyncStorage } = createAsyncStorage([[name, '{"a":"1"}']]);
        const obs$ = observable<Record<string, string>>();
        syncObservable(obs$, synced({ persist: { name, plugin: observablePersistAsyncStorage({ AsyncStorage }) } }));
        await promiseTimeout(1);

        expect(obs$.get()).toEqual({ a: '1' });
    });
});

describe('AsyncStorage resetPersistence', () => {
    test('deleteTable and deleteMetadata clear the in-memory copy', async () => {
        const { AsyncStorage, store } = createAsyncStorage([
            ['table', '{"a":"1"}'],
            ['table__m', '{"lastSync":5}'],
        ]);
        const plugin = observablePersistAsyncStorage({ AsyncStorage, preload: ['table'] });
        await plugin.initialize({});
        expect(plugin.getTable('table', {})).toEqual({ a: '1' });

        await plugin.deleteTable('table');
        await plugin.deleteMetadata('table');

        expect(store.size).toBe(0);
        expect(plugin.getTable('table', {})).toEqual({});
        expect(plugin.getMetadata('table')).toEqual({});
    });

    test('saving after resetPersistence does not write the deleted data back', async () => {
        const name = getPersistName();
        const { AsyncStorage, store } = createAsyncStorage();
        const obs$ = observable<Record<string, string>>();
        syncObservable(
            obs$,
            synced({ persist: { name, plugin: observablePersistAsyncStorage({ AsyncStorage }), retrySync: true } }),
        );
        await promiseTimeout(1);
        obs$.a.set('old');
        await promiseTimeout(5);
        expect(JSON.parse(store.get(name)!)).toEqual({ a: 'old' });

        await syncState(obs$).resetPersistence();
        expect(store.has(name)).toBe(false);

        obs$.b.set('new');
        await promiseTimeout(5);
        expect(JSON.parse(store.get(name)!)).toEqual({ b: 'new' });
    });
});
