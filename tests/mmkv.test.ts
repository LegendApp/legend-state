import { createRequire } from 'node:module';
import { ObservablePersistLocalStorageBase } from '../src/persist-plugins/local-storage';
import { mockLocalStorage, promiseTimeout } from './testglobals';
import type { Change } from '../src/observableInterfaces';
import { observable } from '../src/observable';
import { syncObservable } from '../src/sync/syncObservable';
import { when } from '../src/when';

// Run with MMKV_TEST_VERSION=legacy to exercise the constructor/delete API as well.
jest.mock('react-native-mmkv', () => {
    const stores = new Map<string, Map<string, string | number | boolean>>();
    class Storage {
        data: Map<string, string | number | boolean>;
        constructor(config: { id: string }) {
            if (!stores.has(config.id)) stores.set(config.id, new Map());
            this.data = stores.get(config.id)!;
        }
        set(key: string, value: string | number | boolean) {
            expect(['string', 'number', 'boolean']).toContain(typeof value);
            this.data.set(key, value);
        }
        getString(key: string) {
            const value = this.data.get(key);
            return typeof value === 'string' ? value : undefined;
        }
    }
    class LegacyStorage extends Storage {
        delete(key: string) {
            this.data.delete(key);
        }
    }
    class ModernStorage extends Storage {
        remove(key: string) {
            this.data.delete(key);
        }
    }
    return process.env.MMKV_TEST_VERSION === 'legacy'
        ? { MMKV: LegacyStorage }
        : { createMMKV: (config: { id: string }) => new ModernStorage(config) };
});
// Load after registering the native mock. Bun evaluates static imports first.
const { ObservablePersistMMKV }: typeof import('../src/persist-plugins/mmkv') =
    createRequire(__filename)('../src/persist-plugins/mmkv');
let id = 0;
const config = {};
function create() {
    const options = { id: `test-${++id}` };
    return { options, plugin: new ObservablePersistMMKV(options) };
}
function rootChange(value: unknown): Change[] {
    return [{ path: [], pathTypes: [], prevAtPath: undefined, valueAtPath: value }];
}

describe(`MMKV ${process.env.MMKV_TEST_VERSION || 'modern'}`, () => {
    for (const value of [null, false, 0, '', 'value', { value: null }, [null, false, 0, '']]) {
        it(`roundtrips ${JSON.stringify(value)}`, () => {
            const { plugin, options } = create();
            plugin.set('table', rootChange(value), config);
            const reloaded = new ObservablePersistMMKV(options);
            expect(reloaded.getTable('table', { missing: true }, config)).toStrictEqual(value);
        });
    }
    it('keeps null distinct from deletion and permits recreation', () => {
        const { plugin, options } = create();
        plugin.set('table', rootChange(null), config);
        expect(new ObservablePersistMMKV(options).getTable('table', { missing: true }, config)).toBeNull();
        plugin.deleteTable('table', config);
        expect(new ObservablePersistMMKV(options).getTable('table', { missing: true }, config)).toStrictEqual({
            missing: true,
        });
        plugin.set('table', rootChange('recreated'), config);
        expect(new ObservablePersistMMKV(options).getTable('table', {}, config)).toBe('recreated');
    });
    it('uses the selected deletion API for undefined and metadata', () => {
        const { plugin, options } = create();
        plugin.set('table', rootChange('saved'), config);
        plugin.set('table', rootChange(undefined), config);
        expect(new ObservablePersistMMKV(options).getTable('table', { missing: true }, config)).toStrictEqual({
            missing: true,
        });
        plugin.setMetadata('table', { lastSync: 123 }, config);
        expect(new ObservablePersistMMKV(options).getMetadata('table', config)).toStrictEqual({ lastSync: 123 });
        plugin.deleteMetadata('table', config);
        expect(new ObservablePersistMMKV(options).getMetadata('table', config)).toStrictEqual({});
    });
    it('persists null through syncObservable and reload', async () => {
        const { plugin, options } = create();
        const state = observable<string | null>('initial');
        const status = syncObservable(state, { persist: { name: 'state', plugin } });
        await when(status.isPersistLoaded);
        state.set(null);
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(new ObservablePersistMMKV(options).getTable('state', { missing: true }, config)).toBeNull();
        const reloaded = observable<string | null>('different initial value');
        const reloadStatus = syncObservable(reloaded, {
            persist: { name: 'state', plugin: new ObservablePersistMMKV(options) },
        });
        await when(reloadStatus.isPersistLoaded);
        expect(reloaded.get()).toBeNull();
    });
});

for (const value of [null, false, 0, '']) {
    test(`restores ${JSON.stringify(value)} over a nonempty array initializer`, async () => {
        const { plugin, options } = create();
        plugin.set('state', rootChange(value), config);
        const state = observable<unknown>([1]);
        const status = syncObservable(state, {
            persist: { name: 'state', plugin: new ObservablePersistMMKV(options) },
        });
        await when(status.isPersistLoaded);
        expect(state.get()).toStrictEqual(value);
    });
}

for (const adapter of ['LocalStorage', 'MMKV']) {
    for (const key of [1, '1']) {
        for (const identity of [true, false]) {
            test(`${adapter} cold Map deletion (${typeof key}, identity=${identity})`, async () => {
                const { options } = create();
                const storage = mockLocalStorage();
                const sibling = key === 1 ? '1' : 1;
                async function reopen() {
                    const plugin =
                        adapter === 'MMKV'
                            ? new ObservablePersistMMKV(options)
                            : new ObservablePersistLocalStorageBase(storage);
                    const map = observable(new Map<string | number, string | null | undefined>());
                    const transform = identity ? { save: (v: unknown) => v, load: (v: unknown) => v } : undefined;
                    await when(syncObservable(map, { persist: { name: 'rows', plugin, transform } }).isPersistLoaded);
                    return map;
                }
                const first = await reopen();
                first.set(
                    new Map<string | number, string>([
                        [key, 'remove'],
                        [sibling, 'keep'],
                        ['nil', 'old'],
                        ['unset', 'old'],
                    ]),
                );
                await promiseTimeout(0);
                const second = await reopen();
                expect(second.peek().get(key)).toBe('remove');
                second.delete(key);
                second.set(sibling, 'updated');
                await promiseTimeout(0);
                const third = await reopen();
                expect(third.peek().has(key)).toBe(false);
                expect(third.peek().get(sibling)).toBe('updated');
                third.set('nil', null);
                third.set('unset', undefined);
                await promiseTimeout(0);
                const saved = (await reopen()).peek();
                expect(saved.has(key)).toBe(false);
                expect(saved.get(sibling)).toBe('updated');
                expect(saved.get('nil')).toBeNull();
                expect(saved.has('unset')).toBe(true);
                expect(saved.get('unset')).toBeUndefined();
            });
        }
    }
}
