import { syncedCrud } from '@legendapp/state/sync-plugins/crud';
import 'fake-indexeddb/auto';
import { ObservableHint } from '../src/ObservableHint';
import { event } from '../src/event';
import { observable } from '../src/observable';
import { Change } from '../src/observableInterfaces';
import type { Observable } from '../src/observableTypes';
import { observe } from '../src/observe';
import { configureSynced } from '../src/sync/configureSynced';
import { getAllSyncStates, syncObservable, transformSaveData } from '../src/sync/syncObservable';
import { syncState } from '../src/syncState';
import { when } from '../src/when';
import { ObservablePersistPlugin, SyncedOptions, synced } from '../sync';
import { BasicValue, ObservablePersistLocalStorage, getPersistName, localStorage, promiseTimeout } from './testglobals';
import { clone, symbolPlain } from '../src/globals';

describe('Creating', () => {
    test('Loading state works correctly', async () => {
        const persistName = getPersistName();
        const nodes = observable<Record<string, { key: string }>>({});
        let lastSet;
        const state = syncObservable(nodes, {
            persist: {
                plugin: ObservablePersistLocalStorage,
                name: persistName,
            },
            get: async () => {
                const nodes = await new Promise<{ key: string }[]>((resolve) =>
                    setTimeout(() => resolve([{ key: 'key0' }]), 10),
                );
                return nodes.reduce(
                    (acc, node) => {
                        acc[node.key] = node;
                        return acc;
                    },
                    {} as Record<string, { key: string }>,
                );
            },
            set: async ({ value }: { value: any; changes: Change[] }) => {
                lastSet = value;
            },
        });

        await when(state.isPersistLoaded);
        await when(state.isLoaded);
        expect(lastSet).toEqual(undefined);
        expect(nodes.get()).toEqual({ key0: { key: 'key0' } });
    });
    test('syncObservable with synced as options', async () => {
        const persistName = getPersistName();
        const nodes = observable<Record<string, { key: string }>>({});
        let lastSet;
        const state = syncObservable(
            nodes,
            synced({
                persist: {
                    plugin: ObservablePersistLocalStorage,
                    name: persistName,
                },
                get: async () => {
                    const nodes = await new Promise<{ key: string }[]>((resolve) =>
                        setTimeout(() => resolve([{ key: 'key0' }]), 10),
                    );
                    return nodes.reduce(
                        (acc, node) => {
                            acc[node.key] = node;
                            return acc;
                        },
                        {} as Record<string, { key: string }>,
                    );
                },
                set: async ({ value }: { value: any; changes: Change[] }) => {
                    lastSet = value;
                },
            }),
        );

        await when(state.isPersistLoaded);
        await when(state.isLoaded);
        expect(lastSet).toEqual(undefined);
        expect(nodes.get()).toEqual({ key0: { key: 'key0' } });
    });
    test('Throws error if observable is undefined', async () => {
        const nodes = undefined as unknown as Observable<Record<string, any>>;
        expect(() => {
            syncObservable(nodes, {
                persist: {
                    plugin: ObservablePersistLocalStorage,
                    name: getPersistName(),
                },
            });
        }).toThrow('[legend-state] syncObservable called with undefined observable');
    });
});
describe('Transforming data', () => {
    test('transformOutData with transform', async () => {
        const { value } = await transformSaveData({ id: 'id', text: 'a' }, [], [], {
            transform: {
                save: (value) => {
                    value.text = 'b';
                    return value;
                },
            },
        });

        expect(value).toEqual({ id: 'id', text: 'b' });
    });
    test('transform load in synced', () => {
        const value = observable(
            synced({
                get: () => {
                    return { test: 'hi' };
                },
                transform: {
                    load: (value) => ({
                        test: value.test + '1',
                    }),
                },
            }),
        );

        expect(value.get()).toEqual({ test: 'hi1' });
    });
    test('transform save in synced', async () => {
        const setValue$ = observable<string | undefined>(undefined);
        const value = observable(
            synced({
                get: () => {
                    return { test: 'hi' };
                },
                set: ({ value }) => {
                    setValue$.set(value.test);
                },
                transform: {
                    load: (value) => ({
                        test: value.test + '1',
                    }),
                    save: (value) => ({
                        test: value.test.replace('1', '2'),
                    }),
                },
            }),
        );

        expect(value.get()).toEqual({ test: 'hi1' });

        value.test.set('hello1');

        expect(value.get()).toEqual({ test: 'hello1' });
        expect(await when(setValue$)).toEqual('hello2');
    });
    test('transform in persist', async () => {
        const persistName = getPersistName();
        localStorage.setItem(persistName, JSON.stringify({ test: 'hi' }));
        const value = observable(
            synced({
                get: async () => {
                    await promiseTimeout(0);
                    return { test: 'hiz1' };
                },
                persist: {
                    name: persistName,
                    plugin: ObservablePersistLocalStorage,
                    transform: {
                        load: (value) => ({
                            test: value.test + '1',
                        }),
                        save: (value) => ({
                            test: value.test.replace('1', '2'),
                        }),
                    },
                },
            }),
        );

        expect(value.get()).toEqual({ test: 'hi1' });
        await when(() => value.get().test === 'hiz1');
        expect(value.get().test).toEqual('hiz1');

        value.test.set('hello1');
        expect(value.get().test).toEqual('hello1');
        await promiseTimeout(0);
        expect(localStorage.getItem(persistName)).toEqual('{"test":"hello2"}');
    });
    test('transform save in synced', async () => {
        const setValue$ = observable<string | undefined>(undefined);
        const value = observable(
            synced({
                get: () => {
                    return { test: 'hi' };
                },
                set: ({ value }) => {
                    setValue$.set(value.test);
                },
                transform: {
                    load: (value) => ({
                        test: value.test + '1',
                    }),
                    save: (value) => ({
                        test: value.test.replace('1', '2'),
                    }),
                },
            }),
        );

        expect(value.get()).toEqual({ test: 'hi1' });

        value.test.set('hello1');

        expect(value.get()).toEqual({ test: 'hello1' });
        expect(await when(setValue$)).toEqual('hello2');
    });
});
describe('Pending', () => {
    test('Pending created and updated', async () => {
        const persistName = getPersistName();
        let isOk = false;
        let didSetWrongValue = false;
        const obs$ = observable(
            synced({
                get: () => {
                    return { test: 'hi' };
                },
                set: ({ value }) => {
                    didSetWrongValue = value.test !== obs$.get().test;
                    expect(value.test).toEqual(obs$.get().test);
                    if (!isOk) {
                        throw new Error('Did not save' + value);
                    }
                },
                persist: {
                    plugin: ObservablePersistLocalStorage,
                    name: persistName,
                },
                retry: {
                    times: 2,
                    delay: 1,
                    backoff: 'constant',
                },
            }),
        );

        const state$ = syncState(obs$);

        // Sets pending
        obs$.test.set('hello');
        await promiseTimeout(0);
        let pending = state$.getPendingChanges();
        expect(pending).toEqual({ test: { p: 'hi', t: ['object'], h: [], v: 'hello', c: true } });

        // Updates pending
        obs$.test.set('hello2');
        await promiseTimeout(0);
        expect(didSetWrongValue).toEqual(false);

        pending = state$.getPendingChanges();
        expect(pending).toEqual({ test: { p: 'hi', t: ['object'], h: [[]], v: 'hello2', c: true } });

        // Let it save
        isOk = true;

        await promiseTimeout(10);

        pending = state$.getPendingChanges();
        expect(pending).toEqual({});

        isOk = false;

        // Nothing changed
        obs$.test.set('hello2');

        await promiseTimeout(0);
        pending = state$.getPendingChanges();
        expect(pending).toEqual({});

        // Changed again
        obs$.test.set('hello');

        await promiseTimeout(0);
        pending = state$.getPendingChanges();
        expect(pending).toEqual({ test: { p: 'hello2', t: ['object'], h: [], v: 'hello', c: true } });

        // Let it save
        isOk = true;

        await promiseTimeout(10);

        pending = state$.getPendingChanges();
        expect(pending).toEqual({});
        expect(didSetWrongValue).toEqual(false);
    });
    test('wider pending change replaces deeper pending changes, including after a restart', async () => {
        const persistName = getPersistName();
        const create = () =>
            observable(
                synced({
                    initial: { g: { a: 0, b: { c: 0 } }, other: 0 } as Record<string, any>,
                    set: () => {
                        throw new Error('offline');
                    },
                    persist: { plugin: ObservablePersistLocalStorage, name: persistName, retrySync: true },
                    onError: () => {},
                }),
            );
        const obs$ = create();
        const state$ = syncState(obs$);
        obs$.get();
        await when(state$.isPersistLoaded);

        for (let i = 0; i < 50; i++) obs$['k' + i].set(i);
        await promiseTimeout(0);
        obs$.g.a.set(1);
        await promiseTimeout(0);
        obs$.g.b.c.set(1);
        await promiseTimeout(0);
        expect(Object.keys(state$.getPendingChanges()!).sort()).toEqual(
            ['g/a', 'g/b/c', ...Array.from({ length: 50 }, (_, i) => 'k' + i)].sort(),
        );

        obs$.g.b.set({ c: 2 });
        await promiseTimeout(0);
        expect(Object.keys(state$.getPendingChanges()!)).not.toContain('g/b/c');
        expect(state$.getPendingChanges()!['g/b'].v).toEqual({ c: 2 });

        // Reload persisted pending changes into a new observable, then write the parent
        const obs2$ = create();
        const state2$ = syncState(obs2$);
        obs2$.get();
        await when(state2$.isPersistLoaded);
        expect(Object.keys(state2$.getPendingChanges()!)).toContain('g/a');
        obs2$.g.set({ a: 3, b: { c: 3 } });
        await promiseTimeout(0);
        const keys = Object.keys(state2$.getPendingChanges()!);
        expect(keys.filter((key) => key.startsWith('g'))).toEqual(['g']);
        expect(keys.length).toEqual(51);

        obs2$.set({ g: 4 });
        await promiseTimeout(0);
        expect(Object.keys(state2$.getPendingChanges()!)).toEqual(['']);
    });
    test('pending clears after newer save resolves while older save is in-flight', async () => {
        const persistName = getPersistName();
        const allowFirst$ = observable(false);
        const allowSecond$ = observable(false);
        let setCalls = 0;
        const obs$ = observable(
            synced({
                initial: { test: 'init' },
                set: async ({ value, update }) => {
                    setCalls += 1;
                    if (setCalls === 1) {
                        await when(allowFirst$);
                        update({ value: { test: value.test } });
                    } else if (setCalls === 2) {
                        await when(allowSecond$);
                        update({ value: { test: value.test } });
                    }
                },
                persist: {
                    plugin: ObservablePersistLocalStorage,
                    name: persistName,
                    retrySync: true,
                },
            }),
        );

        const state$ = syncState(obs$);
        obs$.get();
        await when(state$.isPersistLoaded);

        obs$.test.set('first');
        await promiseTimeout(0);
        obs$.test.set('second');
        await promiseTimeout(0);

        allowSecond$.set(true);
        await promiseTimeout(10);

        expect(obs$.test.get()).toBe('second');
        expect(state$.getPendingChanges()).toEqual({});

        allowFirst$.set(true);
        await promiseTimeout(10);

        expect(obs$.test.get()).toBe('second');
        expect(state$.getPendingChanges()).toEqual({});
    });
    test('out-of-order saves clear only the completed path', async () => {
        const persistName = getPersistName();
        const allowFirst$ = observable(false);
        const allowSecond$ = observable(false);
        let setCalls = 0;
        const obs$ = observable(
            synced({
                initial: { a: 0, b: 0 },
                set: async ({ value, update }) => {
                    setCalls += 1;
                    if (setCalls === 1) {
                        await when(allowFirst$);
                        update({ value: { a: value.a } });
                    } else if (setCalls === 2) {
                        await when(allowSecond$);
                        update({ value: { b: value.b } });
                    }
                },
                persist: {
                    plugin: ObservablePersistLocalStorage,
                    name: persistName,
                    retrySync: true,
                },
            }),
        );

        const state$ = syncState(obs$);
        obs$.get();
        await when(state$.isPersistLoaded);

        obs$.a.set(1);
        await promiseTimeout(0);
        obs$.b.set(2);
        await promiseTimeout(0);

        allowSecond$.set(true);
        await promiseTimeout(10);

        const pendingAfterSecond = state$.getPendingChanges();
        expect(pendingAfterSecond).toEqual({ a: { p: 0, t: ['object'], h: [], v: 1, c: true } });

        const metadataAfterSecond = JSON.parse(localStorage.getItem(persistName + '__m')!);
        expect(metadataAfterSecond.pending).toEqual(pendingAfterSecond);

        allowFirst$.set(true);
        await promiseTimeout(10);

        expect(obs$.get()).toEqual({ a: 1, b: 2 });
        expect(state$.getPendingChanges()).toEqual({});

        const metadataAfterFirst = JSON.parse(localStorage.getItem(persistName + '__m')!);
        expect(metadataAfterFirst.pending).toEqual({});
    });
    test('nested path out-of-order saves keep the latest local value', async () => {
        const persistName = getPersistName();
        const allowFirst$ = observable(false);
        const allowSecond$ = observable(false);
        let setCalls = 0;
        const obs$ = observable(
            synced({
                initial: { user: { name: 'init', age: 1 } },
                set: async ({ value, update }) => {
                    setCalls += 1;
                    if (setCalls === 1) {
                        await when(allowFirst$);
                        update({ value: { user: { name: value.user.name } } });
                    } else if (setCalls === 2) {
                        await when(allowSecond$);
                        update({ value: { user: { name: value.user.name } } });
                    }
                },
                persist: {
                    plugin: ObservablePersistLocalStorage,
                    name: persistName,
                    retrySync: true,
                },
            }),
        );

        const state$ = syncState(obs$);
        obs$.get();
        await when(state$.isPersistLoaded);

        obs$.user.name.set('first');
        await promiseTimeout(0);
        obs$.user.name.set('second');
        await promiseTimeout(0);

        allowSecond$.set(true);
        await promiseTimeout(10);

        expect(obs$.user.name.get()).toBe('second');
        expect(state$.getPendingChanges()).toEqual({});

        allowFirst$.set(true);
        await promiseTimeout(10);

        expect(obs$.user.name.get()).toBe('second');
        expect(state$.getPendingChanges()).toEqual({});
    });
    test('array index out-of-order saves keep the latest local value', async () => {
        const persistName = getPersistName();
        const allowFirst$ = observable(false);
        const allowSecond$ = observable(false);
        let setCalls = 0;
        const obs$ = observable(
            synced({
                initial: { items: ['init'] },
                set: async ({ value, update }) => {
                    setCalls += 1;
                    if (setCalls === 1) {
                        await when(allowFirst$);
                        update({ value: { items: value.items } });
                    } else if (setCalls === 2) {
                        await when(allowSecond$);
                        update({ value: { items: value.items } });
                    }
                },
                persist: {
                    plugin: ObservablePersistLocalStorage,
                    name: persistName,
                    retrySync: true,
                },
            }),
        );

        const state$ = syncState(obs$);
        obs$.get();
        await when(state$.isPersistLoaded);

        obs$.items[0].set('first');
        await promiseTimeout(0);
        obs$.items[0].set('second');
        await promiseTimeout(0);

        allowSecond$.set(true);
        await promiseTimeout(10);

        expect(obs$.items[0].get()).toBe('second');
        expect(state$.getPendingChanges()).toEqual({});

        allowFirst$.set(true);
        await promiseTimeout(10);

        expect(obs$.items[0].get()).toBe('second');
        expect(state$.getPendingChanges()).toEqual({});
    });
    test('newer save without update does not allow older snapshot to overwrite', async () => {
        const persistName = getPersistName();
        const allowFirst$ = observable(false);
        const allowSecond$ = observable(false);
        let setCalls = 0;
        const obs$ = observable(
            synced({
                initial: { count: 0 },
                set: async ({ value, update }) => {
                    setCalls += 1;
                    if (setCalls === 1) {
                        await when(allowFirst$);
                        update({ value: { count: value.count } });
                    } else if (setCalls === 2) {
                        await when(allowSecond$);
                    }
                },
                persist: {
                    plugin: ObservablePersistLocalStorage,
                    name: persistName,
                    retrySync: true,
                },
            }),
        );

        const state$ = syncState(obs$);
        obs$.get();
        await when(state$.isPersistLoaded);

        obs$.count.set(1);
        await promiseTimeout(0);
        obs$.count.set(2);
        await promiseTimeout(0);

        allowSecond$.set(true);
        await promiseTimeout(10);

        expect(obs$.count.get()).toBe(2);
        expect(state$.getPendingChanges()).toEqual({});

        allowFirst$.set(true);
        await promiseTimeout(10);

        expect(obs$.count.get()).toBe(2);
        expect(state$.getPendingChanges()).toEqual({});
    });
    test('pending retains unacknowledged paths when update changes list is partial', async () => {
        const persistName = getPersistName();
        const allowUpdate$ = observable(false);
        const obs$ = observable(
            synced({
                initial: { count: 0, note: 'init' },
                set: async ({ value, update }) => {
                    await when(allowUpdate$);
                    update({
                        value: { count: value.count + 1, note: 'from-server' },
                        changes: [
                            {
                                path: ['count'],
                                pathTypes: ['object'],
                                valueAtPath: value.count,
                                prevAtPath: value.count - 1,
                                pathStr: 'count',
                            },
                        ],
                    });
                },
                persist: {
                    plugin: ObservablePersistLocalStorage,
                    name: persistName,
                    retrySync: true,
                },
            }),
        );

        const state$ = syncState(obs$);
        obs$.get();
        await when(state$.isPersistLoaded);

        obs$.count.set(1);
        await promiseTimeout(0);
        obs$.note.set('local');
        await promiseTimeout(0);

        allowUpdate$.set(true);
        await promiseTimeout(20);

        expect(obs$.count.get()).toBe(2);
        expect(obs$.note.get()).toBe('local');

        const pending = state$.getPendingChanges();
        expect(pending).toEqual({ note: { p: 'init', t: ['object'], h: [], v: 'local', c: true } });

        const metadata = JSON.parse(localStorage.getItem(persistName + '__m')!);
        expect(metadata.pending).toEqual(pending);
    });
    test('pending metadata is preserved when older save completes before newer save', async () => {
        const persistName = getPersistName();
        const allowFirst$ = observable(false);
        const allowSecond$ = observable(false);
        let setCalls = 0;
        const obs$ = observable(
            synced({
                initial: { test: 'init' },
                set: async ({ value, update }) => {
                    setCalls += 1;
                    if (setCalls === 1) {
                        await when(allowFirst$);
                        update({ value: { test: value.test } });
                    } else if (setCalls === 2) {
                        await when(allowSecond$);
                    }
                },
                persist: {
                    plugin: ObservablePersistLocalStorage,
                    name: persistName,
                    retrySync: true,
                },
            }),
        );

        const state$ = syncState(obs$);
        obs$.get();
        await when(state$.isPersistLoaded);

        obs$.test.set('first');
        await promiseTimeout(0);
        obs$.test.set('second');
        await promiseTimeout(0);

        allowFirst$.set(true);
        await promiseTimeout(20);

        expect(obs$.test.get()).toBe('second');
        const pendingAfterFirst = state$.getPendingChanges();
        expect(pendingAfterFirst?.test?.v).toBe('second');

        const metadataAfterFirst = JSON.parse(localStorage.getItem(persistName + '__m')!);
        expect(metadataAfterFirst.pending).toEqual(pendingAfterFirst);

        allowSecond$.set(true);
        await promiseTimeout(20);

        expect(state$.getPendingChanges()).toEqual({});
    });
    test('clearPendingChanges clears deferred pending so later updates apply', async () => {
        const allowFirst$ = observable(false);
        const allowSecond$ = observable(false);
        const allowThird$ = observable(false);
        let setCalls = 0;
        const obs$ = observable(
            synced({
                initial: { a: 0, b: 0 },
                get: async ({ value$ }) => value$.peek(),
                onBeforeGet: ({ clearPendingChanges }) => {
                    clearPendingChanges();
                },
                set: async ({ value, update }) => {
                    setCalls += 1;
                    if (setCalls === 1) {
                        await when(allowFirst$);
                        update({ value: { a: value.a } });
                    } else if (setCalls === 2) {
                        await when(allowSecond$);
                        update({ value: { b: value.b } });
                    } else if (setCalls === 3) {
                        await when(allowThird$);
                        update({ value: { a: value.a + 1 } });
                    }
                },
            }),
        );

        obs$.get();

        obs$.a.set(1);
        await promiseTimeout(0);
        obs$.b.set(2);
        await promiseTimeout(0);

        allowFirst$.set(true);
        await promiseTimeout(20);

        await syncState(obs$).sync();

        obs$.a.set(3);
        await promiseTimeout(0);

        allowThird$.set(true);
        await promiseTimeout(20);

        expect(obs$.a.get()).toBe(4);

        allowSecond$.set(true);
        await promiseTimeout(20);
    });
    test('reset clears deferred pending so later updates apply', async () => {
        const allowFirst$ = observable(false);
        const allowSecond$ = observable(false);
        const allowThird$ = observable(false);
        let setCalls = 0;
        const obs$ = observable(
            synced({
                initial: { a: 0, b: 0 },
                set: async ({ value, update }) => {
                    setCalls += 1;
                    if (setCalls === 1) {
                        await when(allowFirst$);
                        update({ value: { a: value.a } });
                    } else if (setCalls === 2) {
                        await when(allowSecond$);
                        update({ value: { b: value.b } });
                    } else if (setCalls === 3) {
                        await when(allowThird$);
                        update({ value: { a: value.a + 1 } });
                    }
                },
            }),
        );

        const state$ = syncState(obs$);
        obs$.get();

        obs$.a.set(1);
        await promiseTimeout(0);
        obs$.b.set(2);
        await promiseTimeout(0);

        allowFirst$.set(true);
        await promiseTimeout(20);

        await state$.reset();

        obs$.a.set(3);
        await promiseTimeout(0);

        allowThird$.set(true);
        await promiseTimeout(20);

        expect(obs$.a.get()).toBe(4);
    });
    test('Pending applied if changed', async () => {
        const persistName = getPersistName();
        const obs$ = observable(
            synced({
                get: () => {
                    return { test: { text: 'hi' } };
                },
                set: ({ value }) => {
                    throw new Error('Did not save' + value);
                },
                persist: {
                    plugin: ObservablePersistLocalStorage,
                    name: persistName,
                    retrySync: true,
                },
            }),
        );

        obs$.get();

        const state$ = syncState(obs$);

        // Sets pending
        obs$.test.set({ text: 'hello' });
        await promiseTimeout(0);
        const pending = state$.getPendingChanges();
        expect(pending).toEqual({ test: { p: { text: 'hi' }, t: ['object'], h: [], v: { text: 'hello' }, c: true } });

        // Copy pending to new one to emulate reload
        const persistName2 = getPersistName();
        localStorage.setItem(persistName2, localStorage.getItem(persistName)!);
        localStorage.setItem(persistName2 + '__m', localStorage.getItem(persistName + '__m')!);

        let valueSetTo = undefined;
        const didSet$ = observable(false);
        const obs2$ = observable(
            synced({
                get: () => {
                    return { test: { text: 'hi' } };
                },
                set: ({ value, update }) => {
                    valueSetTo = value;
                    update({ value });
                    didSet$.set(true);
                },
                persist: {
                    plugin: ObservablePersistLocalStorage,
                    name: persistName2,
                    retrySync: true,
                },
            }),
        );

        const state2$ = syncState(obs2$);

        obs2$.get();

        await when(didSet$);
        await promiseTimeout(0);

        // Should have deleted the pending because it's the same
        const pending2 = state2$.getPendingChanges();
        expect(pending2).toEqual({});

        expect(valueSetTo).toEqual({ test: { text: 'hello' } });
    });
    test('Pending removed if already equal', async () => {
        const persistName = getPersistName();
        const obs$ = observable(
            synced({
                get: () => {
                    return { test: { text: 'hi' } };
                },
                set: ({ value }) => {
                    throw new Error('Did not save' + value);
                },
                persist: {
                    plugin: ObservablePersistLocalStorage,
                    name: persistName,
                    retrySync: true,
                },
            }),
        );

        obs$.get();

        const state$ = syncState(obs$);

        // Sets pending
        obs$.test.set({ text: 'hello' });
        await promiseTimeout(0);
        const pending = state$.getPendingChanges();
        expect(pending).toEqual({ test: { p: { text: 'hi' }, t: ['object'], h: [], v: { text: 'hello' }, c: true } });

        // Copy pending to new one to emulate reload
        const persistName2 = getPersistName();
        localStorage.setItem(persistName2, localStorage.getItem(persistName)!);
        localStorage.setItem(persistName2 + '__m', localStorage.getItem(persistName + '__m')!);

        const obs2$ = observable(
            synced({
                get: () => {
                    return { test: { text: 'hello' } };
                },
                set: ({ value }) => {
                    throw new Error('Did not save' + value);
                },
                persist: {
                    plugin: ObservablePersistLocalStorage,
                    name: persistName2,
                    retrySync: true,
                },
            }),
        );

        const state2$ = syncState(obs2$);

        obs2$.get();
        await promiseTimeout(0);

        // Should have deleted the pending because it's the same
        const pending2 = state2$.getPendingChanges();
        expect(pending2).toEqual({});
    });
    test('set to same as previous removes from remote changes', async () => {
        let didSave = false;
        const obs$ = observable(
            synced({
                get: () => {
                    return 'hi';
                },
                set: () => {
                    didSave = true;
                },
            }),
        );

        obs$.set('hello');
        obs$.set('hi');

        await promiseTimeout(0);

        expect(didSave).toEqual(false);
    });
    test('pending without a get', async () => {
        const persistName = getPersistName();
        localStorage.setItem(persistName, '{"test":"hi"}');
        localStorage.setItem(persistName + '__m', '{"pending":{"":{"p":{"test":"hello"},"t":[],"v":{"test":"hi"}}}}');
        const obs$ = observable({});
        const saved$ = observable(undefined);
        syncObservable(obs$, {
            set: ({ value }) => {
                saved$.set(value);
            },
            persist: {
                name: persistName,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);

        expect(obs$.get()).toEqual({ test: 'hi' });
        expect(syncState(obs$).isLoaded.get()).toEqual(true);

        await promiseTimeout(0);

        expect(await when(saved$)).toEqual({ test: 'hi' });
    });
});
describe('sync state', () => {
    test('isGetting and isSetting', async () => {
        const canSet$ = observable(false);
        const obs$ = observable(
            synced({
                get: () => {
                    return promiseTimeout(1, 'hi');
                },
                set: async () => {
                    await when(canSet$);
                },
            }),
        );
        const state$ = syncState(obs$);

        expect(state$.isGetting.get()).toEqual(false);
        expect(obs$.get()).toEqual(undefined);
        expect(state$.isGetting.get()).toEqual(true);
        await promiseTimeout(1);
        expect(state$.isGetting.get()).toEqual(false);
        expect(obs$.get()).toEqual('hi');

        obs$.set('hello');

        await when(state$.isSetting);

        expect(state$.numPendingSets.get()).toEqual(1);
        expect(state$.isSetting.get()).toEqual(true);
        canSet$.set(true);
        await promiseTimeout(1);
        expect(state$.isSetting.get()).toEqual(false);
    });
});
describe('persist objects', () => {
    test('persist object with functions', async () => {
        const persistName = getPersistName();
        const draftBom$ = observable({
            items: [] as string[],
            addItem(item: string) {
                const newItems = Array.from(new Set(draftBom$.items.get()).add(item));
                draftBom$.items.set(newItems);
            },
            deleteItem(item: string) {
                const newItems = draftBom$.items.get().filter((i) => i !== item);
                draftBom$.items.set(newItems);
            },
        });
        syncObservable(draftBom$, {
            persist: {
                plugin: ObservablePersistLocalStorage,
                name: persistName,
            },
        });

        draftBom$.addItem('hi');

        await promiseTimeout(0);

        const localValue = localStorage.getItem(persistName);
        expect(localValue).toBe(`{"items":["hi"]}`);

        const addItem = (item: string) => {
            const newItems = Array.from(new Set(draftBom$.items.get()).add(item));
            draftBom$.items.set(newItems);
        };
        const deleteItem = (item: string) => {
            const newItems = draftBom$.items.get().filter((i) => i !== item);
            draftBom$.items.set(newItems);
        };

        const draftBom2$ = observable({
            items: [] as string[],
            addItem,
            deleteItem,
        });
        syncObservable(draftBom2$, {
            persist: {
                plugin: ObservablePersistLocalStorage,
                name: persistName,
            },
        });

        expect(JSON.stringify(draftBom2$.get())).toEqual(JSON.stringify({ addItem, deleteItem, items: ['hi'] }));
    });
    test('Map merges from persistence correctly', async () => {
        interface TableState {
            columnFilters: any;
            sorting: any;
            pagination: any;
            search: string;
        }

        const initial = {
            columnFilters: 'hi1',
            sorting: ['hi2'],
            pagination: { hi3: 'hi4' },
            search: 'hi5',
        };

        const tablesState$ = observable({
            tables: new Map<string, TableState>([['XX', initial]]),
        });

        const myPersist = configureSynced(synced, {
            persist: {
                plugin: ObservablePersistLocalStorage,
            },
        });

        const persistName = getPersistName();

        syncObservable(
            tablesState$,
            myPersist({
                persist: {
                    name: persistName,
                },
            }),
        );

        expect(tablesState$.get()).toEqual({
            tables: new Map([['XX', clone(initial)]]),
        });

        tablesState$.tables.get('XX').sorting.set([]);

        expect(tablesState$.get()).toEqual({
            tables: new Map([['XX', clone(initial)]]),
        });

        await promiseTimeout(0);

        expect(localStorage.getItem(persistName)).toEqual(
            '{"tables":{"__LSType":"Map","value":[["XX",{"columnFilters":"hi1","sorting":[],"pagination":{"hi3":"hi4"},"search":"hi5"}]]}}',
        );

        const tablesState2$ = observable({
            tables: new Map<string, TableState>([['XX', clone(initial)]]),
        });
        syncObservable(
            tablesState2$,
            myPersist({
                persist: {
                    name: persistName,
                },
            }),
        );

        expect(tablesState2$.get()).toEqual({
            tables: new Map([['XX', clone(initial)]]),
        });
    });
    test('Map merges from persistence correctly', async () => {
        const obs$ = observable({
            m: new Map([
                ['v1', { h1: 'h1', h2: [] }],
                ['v2', { h1: 'h3', h2: [1] }],
            ]),
        });

        const mySynced = configureSynced(synced, {
            persist: {
                plugin: ObservablePersistLocalStorage,
            },
        });

        const persistName = getPersistName();

        syncObservable(
            obs$,
            mySynced({
                persist: {
                    name: persistName,
                },
            }),
        );

        expect(obs$.get()).toEqual({
            m: new Map([
                ['v1', { h1: 'h1', h2: [] }],
                ['v2', { h1: 'h3', h2: [1] }],
            ]),
        });

        // Set h2 on v2
        obs$.m.get('v2').h2.set([]);

        expect(obs$.get()).toEqual({
            m: new Map([
                ['v1', { h1: 'h1', h2: [] }],
                ['v2', { h1: 'h3', h2: [] }],
            ]),
        });

        await promiseTimeout(0);

        expect(localStorage.getItem(persistName)).toEqual(
            '{"m":{"__LSType":"Map","value":[["v1",{"h1":"h1","h2":[]}],["v2",{"h1":"h3","h2":[]}]]}}',
        );

        const obs2$ = observable({
            m: new Map([
                ['v1', { h1: 'h1', h2: [] }],
                ['v2', { h1: 'h3', h2: [1] }],
            ]),
        });
        syncObservable(
            obs2$,
            mySynced({
                persist: {
                    name: persistName,
                },
            }),
        );

        expect(obs2$.get()).toEqual({
            m: new Map([
                ['v1', { h1: 'h1', h2: [] }],
                ['v2', { h1: 'h3', h2: [] }],
            ]),
        });
    });
    test('Splicing an array persists it', async () => {
        const persistName = getPersistName();
        const obs$ = observable({
            items: [] as string[],
        });
        syncObservable(obs$, {
            persist: {
                plugin: ObservablePersistLocalStorage,
                name: persistName,
            },
        });

        obs$.items.push('hi');

        await promiseTimeout(0);

        const localValue = localStorage.getItem(persistName);
        expect(localValue).toBe(`{"items":["hi"]}`);

        obs$.items.splice(0, 1);

        await promiseTimeout(0);

        const localValue2 = localStorage.getItem(persistName);
        expect(localValue2).toBe(`{"items":[]}`);
    });
    test('first root array pushes persist a complete array', async () => {
        const persistName = getPersistName();
        const obs$ = observable<string[]>();
        const state$ = syncObservable(obs$, {
            persist: {
                plugin: ObservablePersistLocalStorage,
                name: persistName,
            },
        });

        await when(state$.isPersistLoaded);
        obs$.push('item1');
        obs$.push('item2');
        obs$.push('item3');
        await promiseTimeout(0);

        expect(localStorage.getItem(persistName)).toEqual('["item1","item2","item3"]');
    });
    test('first root Map delete persists the remaining entries', async () => {
        const persistName = getPersistName();
        const obs$ = observable(
            new Map([
                ['key1', 'value1'],
                ['key2', 'value2'],
            ]),
        );
        const state$ = syncObservable(obs$, {
            persist: {
                plugin: ObservablePersistLocalStorage,
                name: persistName,
            },
        });

        await when(state$.isPersistLoaded);
        obs$.delete('key2');
        await promiseTimeout(0);

        expect(localStorage.getItem(persistName)).toEqual('{"__LSType":"Map","value":[["key1","value1"]]}');
    });
    test('first nested change with remote sync keeps its pending entry', async () => {
        const persistName = getPersistName();
        const sent: (string | number)[][][] = [];
        let release!: () => void;
        const obs$ = observable<string[]>();
        const state$ = syncObservable(obs$, {
            persist: {
                plugin: ObservablePersistLocalStorage,
                name: persistName,
                retrySync: true,
            },
            set: ({ changes }) => {
                sent.push(changes.map((change) => change.path));
                return new Promise<void>((resolve) => (release = resolve));
            },
        });

        await when(state$.isPersistLoaded);
        obs$.push('item1');
        await promiseTimeout(0);

        expect(localStorage.getItem(persistName)).toEqual('["item1"]');
        expect(Object.keys(state$.getPendingChanges() || {})).toEqual(['0']);
        expect(sent).toEqual([[['0']]]);

        release();
        await when(() => !state$.isSetting.get());
        expect(state$.getPendingChanges()).toEqual({});
    });
    test('initial values remain an in-code default until the first change', async () => {
        const persistName = getPersistName();
        const obs$ = observable(['item1', 'item2']);
        const state$ = syncObservable(obs$, {
            persist: {
                plugin: ObservablePersistLocalStorage,
                name: persistName,
            },
        });

        await when(state$.isPersistLoaded);
        await promiseTimeout(0);

        expect(obs$.get()).toEqual(['item1', 'item2']);
        expect(localStorage.getItem(persistName)).toEqual(null);
    });
});
describe('get mode', () => {
    test('synced get sets by default', async () => {
        const obs$ = observable(
            synced<Record<string, string>>({
                get: () => promiseTimeout(1, { key1: 'hi', key2: 'hi' }),
                initial: { key0: 'hello' },
            }),
        );

        expect(obs$.get()).toEqual({ key0: 'hello' });
        await promiseTimeout(1);
        expect(obs$.get()).toEqual({ key1: 'hi', key2: 'hi' });
    });
    test('synced get assigns with option', async () => {
        const obs$ = observable(
            synced<Record<string, string>>({
                get: () => promiseTimeout(1, { key1: 'hi', key2: 'hi' }),
                initial: { key0: 'hello' },
                mode: 'assign',
            }),
        );

        expect(obs$.get()).toEqual({ key0: 'hello' });
        await promiseTimeout(1);
        expect(obs$.get()).toEqual({ key0: 'hello', key1: 'hi', key2: 'hi' });
    });
    test('synced get merges with option', async () => {
        const obs$ = observable(
            synced<Record<string, any>>({
                get: () => promiseTimeout(1, { key1: 'hi', key2: 'hi', obj: { a: true, c: true } }),
                initial: { key0: 'hello', obj: { a: false, b: true } },
                mode: 'merge',
            }),
        );

        expect(obs$.get()).toEqual({ key0: 'hello', obj: { a: false, b: true } });
        await promiseTimeout(1);
        expect(obs$.get()).toEqual({ key0: 'hello', key1: 'hi', key2: 'hi', obj: { a: true, b: true, c: true } });
    });
    test('synced get assigns with setMode', async () => {
        const obs$ = observable(
            synced<Record<string, string>>({
                get: (params) => {
                    params.mode = 'assign';
                    return promiseTimeout(1, { key1: 'hi', key2: 'hi' });
                },
                initial: { key0: 'hello' },
            }),
        );

        expect(obs$.get()).toEqual({ key0: 'hello' });
        await promiseTimeout(1);
        expect(obs$.get()).toEqual({ key0: 'hello', key1: 'hi', key2: 'hi' });
    });
    test('linked setting mode overrides option', async () => {
        const obs$ = observable(
            synced<Record<string, any>>({
                get: (params) => {
                    params.mode = 'merge';
                    return promiseTimeout(1, { key1: 'hi', key2: 'hi', obj: { a: true, c: true } });
                },
                initial: { key0: 'hello', obj: { a: false, b: true } },
                mode: 'assign',
            }),
        );

        // Expect it should merge
        expect(obs$.get()).toEqual({ key0: 'hello', obj: { a: false, b: true } });
        await promiseTimeout(1);
        expect(obs$.get()).toEqual({ key0: 'hello', key1: 'hi', key2: 'hi', obj: { a: true, b: true, c: true } });
    });
});
describe('global config', () => {
    test('takes global config persist changes', async () => {
        let setTo: any = undefined;
        const didSet$ = observable(false);
        const mySynced = configureSynced(synced, {
            persist: {
                retrySync: true,
                plugin: ObservablePersistLocalStorage,
            },
        });

        const persistName = getPersistName();
        const obs$ = observable(
            mySynced({
                get: async () => {
                    await promiseTimeout(0);
                    return { test: false };
                },
                set: async ({ value }) => {
                    setTo = value;
                    didSet$.set(true);
                    // TODO Should this work instead of throwing?
                    // return Promise.reject();
                    throw new Error();
                },
                persist: {
                    name: persistName,
                },
            }),
        );

        obs$.get();

        await when(syncState(obs$).isLoaded);

        obs$.set({ test: true });

        await when(didSet$);

        expect(setTo).toEqual({ test: true });

        expect(localStorage.getItem(persistName)).toEqual('{"test":true}');
        // Ensure pending to check retrySync worked
        expect(localStorage.getItem(persistName + '__m')).toEqual(
            '{"pending":{"":{"p":{"test":false},"t":[],"h":[],"v":{"test":true},"c":true}},"__LSFormat":1}',
        );
    });
});

describe('clear persist', () => {
    test('clear individual persist', async () => {
        const persistName = getPersistName();
        const obs$ = observable(
            synced({
                get: async () => {
                    await promiseTimeout(0);
                    return { test: false };
                },
                persist: {
                    name: persistName,
                    plugin: ObservablePersistLocalStorage,
                },
            }),
        );

        obs$.get();

        await when(syncState(obs$).isLoaded);
        await promiseTimeout(1);

        expect(localStorage.getItem(persistName)).toEqual('{"test":false}');

        const state$ = syncState(obs$);
        state$.resetPersistence();

        expect(localStorage.getItem(persistName)).toEqual(null);
    });
    test('clear all persists', async () => {
        const persistName = getPersistName();
        const obs$ = observable(
            synced({
                get: async () => {
                    await promiseTimeout(0);
                    return { test: false };
                },
                persist: {
                    name: persistName,
                    plugin: ObservablePersistLocalStorage,
                },
            }),
        );

        obs$.get();

        await when(syncState(obs$).isLoaded);
        await promiseTimeout(1);

        expect(localStorage.getItem(persistName)).toEqual('{"test":false}');

        const states$ = getAllSyncStates();
        await Promise.all(states$.map(([state$]) => state$.resetPersistence()));

        expect(localStorage.getItem(persistName)).toEqual(null);
    });
});

describe('reset sync state', () => {
    async function testReset(initial: any) {
        const persistName = getPersistName();
        let numGets = 0;
        let lastLastSync: number | undefined = undefined;
        const obs$ = observable(
            synced({
                get: async ({ lastSync, updateLastSync }) => {
                    lastLastSync = lastSync;
                    numGets++;
                    await promiseTimeout(0);
                    updateLastSync(10);
                    return { test: numGets };
                },
                persist: {
                    name: persistName,
                    plugin: ObservablePersistLocalStorage,
                },
                initial,
            }),
        );

        obs$.get();

        const state$ = syncState(obs$);
        await when(state$.isLoaded);
        await promiseTimeout(1);

        expect(lastLastSync).toEqual(undefined);
        expect(numGets).toEqual(1);
        expect(localStorage.getItem(persistName)).toEqual('{"test":1}');

        await state$.sync();

        expect(lastLastSync).toEqual(10);
        expect(numGets).toEqual(2);

        await state$.reset();

        expect(localStorage.getItem(persistName)).toEqual(null);
        expect(obs$.get()).toEqual(initial);
        expect(state$.isLoaded.get()).toEqual(false);

        obs$.get();

        await when(state$.isLoaded);
        await promiseTimeout(1);

        expect(lastLastSync).toEqual(undefined);

        expect(numGets).toEqual(3);
        expect(localStorage.getItem(persistName)).toEqual('{"test":3}');
    }
    test('reset individual sync state', async () => {
        return testReset(undefined);
    });
    test('reset individual sync state with empty initial', async () => {
        return testReset({});
    });
    test('reset individual sync state with initial', async () => {
        return testReset({ test: 0 });
    });
    test('reset preserves null from an initial function', async () => {
        const obs$ = observable(
            synced<{ changed: boolean } | null>({
                initial: () => null,
            }),
        );
        const state$ = syncState(obs$);

        obs$.get();
        obs$.set({ changed: true });
        await state$.reset();

        expect(obs$.peek()).toBeNull();
    });
    test('reset preserves sparse initial arrays', async () => {
        const obs$ = observable(synced({ initial: new Array<string>(3) }));
        const state$ = syncState(obs$);

        obs$.get();
        obs$.push('changed');
        await state$.reset();

        expect(obs$.peek()).toHaveLength(3);
        expect(Object.keys(obs$.peek())).toEqual([]);
    });
    test('reset preserves detached enumerable properties on initial arrays', async () => {
        const symbol = Symbol('metadata');
        const initial = Object.assign(new Array<string | { count: number }>(3), {
            metadata: { count: 1 },
            [symbol]: { count: 2 },
        });
        initial[1] = 'initial';
        Object.defineProperty(initial, '2', { value: { count: 4 }, configurable: true, writable: true });
        Object.defineProperty(initial, '__proto__', { value: { count: 3 }, enumerable: true });
        const obs$ = observable(synced({ initial }));
        const state$ = syncState(obs$);

        obs$.get();
        obs$.set(Object.assign([], { metadata: { count: 9 }, [symbol]: { count: 9 } }));
        await state$.reset();

        const value = obs$.peek();
        expect(value).toHaveLength(3);
        expect(0 in value).toBe(false);
        expect(value[1]).toBe('initial');
        expect(value[2]).toEqual({ count: 4 });
        expect(value[2]).not.toBe(initial[2]);
        expect(value.metadata).toEqual({ count: 1 });
        expect(value[symbol]).toEqual({ count: 2 });
        expect(Object.getOwnPropertyDescriptor(value, '__proto__')?.value).toEqual({ count: 3 });
        expect(Object.getPrototypeOf(value)).toBe(Array.prototype);
        expect(value.metadata).not.toBe(initial.metadata);
        expect(value[symbol]).not.toBe(initial[symbol]);

        value.metadata.count = 9;
        value[symbol].count = 9;
        (value[2] as { count: number }).count = 9;
        await state$.reset();

        expect(obs$.peek().metadata).toEqual({ count: 1 });
        expect(obs$.peek()[symbol]).toEqual({ count: 2 });
        expect(obs$.peek()[2]).toEqual({ count: 4 });
    });
    test('reset preserves observable hints in initial values', async () => {
        const opaque = ObservableHint.opaque({ count: 1 });
        const plain = ObservableHint.plain({ count: 1 });
        const obs$ = observable(synced({ initial: { opaque, plain } }));
        const state$ = syncState(obs$);

        obs$.get();
        obs$.opaque.set(ObservableHint.opaque({ count: 2 }));
        obs$.plain.set(ObservableHint.plain({ count: 2 }));
        await state$.reset();

        const value = obs$.peek();
        expect(value.opaque).toBe(opaque);
        expect(value.plain).not.toBe(plain);
        expect(value.plain.count).toBe(1);
        expect(value.plain[symbolPlain]).toBe(true);
    });
    test('reset with an empty initial object notifies tracked values repeatedly', async () => {
        const obs$ = observable(
            synced<Record<string, { text: string }>>({
                initial: {},
                persist: {
                    name: getPersistName(),
                    plugin: ObservablePersistLocalStorage,
                },
            }),
        );
        const state$ = syncState(obs$);
        const lengths: number[] = [];
        const dispose = observe(() => {
            lengths.push(Object.values(obs$.get()).length);
        });

        await when(state$.isPersistLoaded);

        obs$.first.set({ text: 'first' });
        await promiseTimeout(0);
        await state$.reset();
        expect(lengths.at(-1)).toEqual(0);

        obs$.second.set({ text: 'second' });
        await promiseTimeout(0);
        await state$.reset();
        expect(lengths.at(-1)).toEqual(0);

        dispose();
    });
    test('reset restores non-JSON initial values', async () => {
        const handler = () => 'initial';
        const mapKey = { id: 'item' };
        const setItem = { id: 'initial' };
        const initial = {
            date: new Date('2025-01-01T00:00:00.000Z'),
            items: new Map([[mapKey, { count: 1 }]]),
            tags: new Set([setItem]),
            handler,
        };
        const obs$ = observable(
            synced({
                initial,
                persist: {
                    name: getPersistName(),
                    plugin: ObservablePersistLocalStorage,
                },
            }),
        );
        const state$ = syncState(obs$);

        obs$.get();
        await when(state$.isPersistLoaded);
        obs$.date.set(new Date('2026-01-01T00:00:00.000Z'));
        obs$.items.set(new Map([[mapKey, { count: 2 }]]));
        obs$.tags.set(new Set([{ id: 'changed' }]));
        await state$.reset();

        const value = obs$.peek();
        expect(value.date).toEqual(new Date('2025-01-01T00:00:00.000Z'));
        expect(value.date).not.toBe(initial.date);
        expect(value.items.get(mapKey)).toEqual({ count: 1 });
        expect(value.items.get(mapKey)).not.toBe(initial.items.get(mapKey));
        expect(value.tags.has(setItem)).toBe(true);
        expect(value.handler).toBe(handler);
    });
});
describe('reset isLoaded', () => {
    test('reset keeps isLoaded false until subscribe update arrives', async () => {
        const allowUpdate$ = observable(false);
        let subscribeCalls = 0;
        const obs$ = observable(
            synced({
                initial: { count: 0 },
                subscribe: ({ update }) => {
                    subscribeCalls += 1;
                    when(allowUpdate$).then(() => {
                        update({ value: { count: 1 } });
                    });
                    return () => {};
                },
            }),
        );

        const state$ = syncState(obs$);
        obs$.get();

        allowUpdate$.set(true);
        await promiseTimeout(20);

        expect(obs$.count.get()).toEqual(1);
        expect(subscribeCalls).toBeGreaterThan(0);

        await state$.reset();

        allowUpdate$.set(false);
        await state$.sync();
        await promiseTimeout(0);

        expect(state$.isLoaded.get()).toEqual(false);
        expect(subscribeCalls).toBeGreaterThan(1);

        allowUpdate$.set(true);
        await promiseTimeout(20);

        expect(obs$.count.get()).toEqual(1);
        expect(state$.isLoaded.get()).toEqual(true);
    });
    test('set-only save does not wait for isLoaded after reset', async () => {
        const allowSet$ = observable(false);
        let didUpdate = false;
        const obs$ = observable(
            synced({
                initial: { count: 0 },
                set: async ({ value, update }) => {
                    await when(allowSet$);
                    update({ value: { count: value.count + 1 } });
                    didUpdate = true;
                },
            }),
        );

        const state$ = syncState(obs$);
        obs$.get();

        await state$.reset();

        expect(state$.isLoaded.get()).toEqual(false);

        obs$.count.set(1);
        await promiseTimeout(0);

        allowSet$.set(true);
        await promiseTimeout(20);

        expect(didUpdate).toEqual(true);
        expect(obs$.count.get()).toEqual(2);
        expect(state$.isLoaded.get()).toEqual(false);
    });
});

describe('multiple persists', () => {
    test('saves to multiple persists with two syncObservable', async () => {
        const persistName1 = getPersistName();
        const persistName2 = getPersistName();
        const obs$ = observable({});
        syncObservable(obs$, {
            persist: {
                name: persistName1,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);
        syncObservable(obs$, {
            persist: {
                name: persistName2,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);

        obs$.set({ test: 'hi' });
        await promiseTimeout(0);

        expect(localStorage.getItem(persistName1)).toEqual('{"test":"hi"}');
        expect(localStorage.getItem(persistName2)).toEqual('{"test":"hi"}');
    });
    test('saves to multiple persists with synced and syncObservable', async () => {
        const persistName1 = getPersistName();
        const persistName2 = getPersistName();
        const obs$ = observable(
            synced({
                initial: {},
                persist: {
                    name: persistName1,
                    plugin: ObservablePersistLocalStorage,
                },
            }),
        );
        syncObservable(obs$, {
            persist: {
                name: persistName2,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);

        obs$.set({ test: 'hi' });
        await promiseTimeout(0);

        expect(localStorage.getItem(persistName1)).toEqual('{"test":"hi"}');
        expect(localStorage.getItem(persistName2)).toEqual('{"test":"hi"}');
    });
    test('loads from multiple persists with two syncObservable /1', async () => {
        const persistName1 = getPersistName();
        const persistName2 = getPersistName();
        localStorage.setItem(persistName1, '{"test":"hi"}');
        const obs$ = observable({});
        syncObservable(obs$, {
            persist: {
                name: persistName1,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);
        syncObservable(obs$, {
            persist: {
                name: persistName2,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);

        expect(obs$.get()).toEqual({ test: 'hi' });
    });
    test('loads from multiple persists with two syncObservable /2', async () => {
        const persistName1 = getPersistName();
        const persistName2 = getPersistName();
        localStorage.setItem(persistName2, '{"test":"hi"}');
        const obs$ = observable({});
        syncObservable(obs$, {
            persist: {
                name: persistName1,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);
        syncObservable(obs$, {
            persist: {
                name: persistName2,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);

        expect(obs$.get()).toEqual({ test: 'hi' });
    });
    test('loads from multiple persists with two syncObservable with diff data', async () => {
        const persistName1 = getPersistName();
        const persistName2 = getPersistName();
        localStorage.setItem(persistName1, '{"test":"hello"}');
        localStorage.setItem(persistName2, '{"test":"hi"}');
        const obs$ = observable({});
        syncObservable(obs$, {
            persist: {
                name: persistName1,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);
        syncObservable(obs$, {
            persist: {
                name: persistName2,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);

        expect(obs$.get()).toEqual({ test: 'hi' });
    });
    test('loads from one remote with two syncObservable', async () => {
        const persistName1 = getPersistName();
        const persistName2 = getPersistName();
        const obs$ = observable();
        syncObservable(obs$, {
            get: () => promiseTimeout(0, { test: 'hi' }),
            persist: {
                name: persistName1,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);
        syncObservable(obs$, {
            persist: {
                name: persistName2,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);

        expect(obs$.get()).toEqual(undefined);
        expect(syncState(obs$).isLoaded.get()).toEqual(false);

        await promiseTimeout(0);

        expect(obs$.get()).toEqual({ test: 'hi' });
    });
    test('gets from two remotes with two syncObservable', async () => {
        const persistName1 = getPersistName();
        const persistName2 = getPersistName();
        const obs$ = observable<BasicValue>();
        syncObservable(obs$, {
            get: () => promiseTimeout(0, { test: 'hi' }),
            persist: {
                name: persistName1,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);
        syncObservable(obs$, {
            get: () => promiseTimeout(10, { test: 'hello' }),
            persist: {
                name: persistName2,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);

        expect(obs$.get()).toEqual(undefined);
        const state$ = syncState(obs$);
        expect(state$.isLoaded.get()).toEqual(false);

        await promiseTimeout(0);

        expect(obs$.get()).toEqual({ test: 'hi' });
        expect(state$.isLoaded.get()).toEqual(false);

        await promiseTimeout(10);

        expect(obs$.get()).toEqual({ test: 'hello' });
        expect(state$.isLoaded.get()).toEqual(true);
    });
    test('saves to second remote with two syncObservable', async () => {
        const persistName1 = getPersistName();
        const persistName2 = getPersistName();
        const obs$ = observable<BasicValue>();
        const saved$ = observable(undefined);
        syncObservable(obs$, {
            get: () => promiseTimeout(0, { test: 'hi' }),
            persist: {
                name: persistName1,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);
        syncObservable(obs$, {
            set: ({ value }) => {
                saved$.set(value);
            },
            persist: {
                name: persistName2,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);

        expect(obs$.get()).toEqual(undefined);
        expect(syncState(obs$).isLoaded.get()).toEqual(false);

        await promiseTimeout(0);

        expect(obs$.get()).toEqual({ test: 'hi' });

        obs$.test.set('hello');

        await promiseTimeout(0);

        expect(await when(saved$)).toEqual({ test: 'hello' });
    });
    test('saves to two remotes with two syncObservable', async () => {
        const persistName1 = getPersistName();
        const persistName2 = getPersistName();
        const obs$ = observable<BasicValue>();
        const saved1$ = observable(undefined);
        const saved2$ = observable(undefined);
        syncObservable(obs$, {
            get: () => promiseTimeout(0, { test: 'hi' }),
            set: ({ value }) => {
                saved1$.set(value);
            },
            persist: {
                name: persistName1,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);
        syncObservable(obs$, {
            set: ({ value }) => {
                saved2$.set(value);
            },
            persist: {
                name: persistName2,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);

        expect(obs$.get()).toEqual(undefined);
        expect(syncState(obs$).isLoaded.get()).toEqual(false);

        await promiseTimeout(0);

        expect(obs$.get()).toEqual({ test: 'hi' });

        obs$.test.set('hello');

        await promiseTimeout(0);

        expect(await when(saved1$)).toEqual({ test: 'hello' });
        expect(await when(saved2$)).toEqual({ test: 'hello' });
    });
    test('loads from multiple persists with two syncObservable with no data in second /1', async () => {
        const persistName1 = getPersistName();
        const persistName2 = getPersistName();
        localStorage.setItem(persistName1, '{"test":"hi"}');
        localStorage.setItem(persistName2, '{}');
        localStorage.setItem(persistName1 + '__m', '{"pending":{"":{"p":{"test":"hello"},"t":[],"v":{"test":"hi"}}}}');
        const obs$ = observable({});
        const saved1$ = observable(undefined);
        const saved2$ = observable(undefined);
        syncObservable(obs$, {
            get: () => promiseTimeout(0, { test: 'hi' }),
            set: ({ value }) => {
                saved1$.set(value);
            },
            persist: {
                name: persistName1,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);
        syncObservable(obs$, {
            set: ({ value }) => {
                saved2$.set(value);
            },
            persist: {
                name: persistName2,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);

        expect(obs$.get()).toEqual({ test: 'hi' });
        expect(syncState(obs$).isLoaded.get()).toEqual(false);

        await promiseTimeout(0);

        expect(await when(saved1$)).toEqual({ test: 'hi' });
        expect(saved2$.peek()).toEqual(undefined);
    });
    test('loads from multiple persists with two syncObservable with no data in second /2', async () => {
        const persistName1 = getPersistName();
        const persistName2 = getPersistName();
        localStorage.setItem(persistName1, '{"test":"hi"}');
        localStorage.setItem(persistName2, '{"test":"hi"}');
        localStorage.setItem(persistName2 + '__m', '{"pending":{"":{"p":{"test":"hello"},"t":[],"v":{"test":"hi"}}}}');
        const obs$ = observable({});
        const saved1$ = observable(undefined);
        const saved2$ = observable(undefined);
        syncObservable(obs$, {
            get: () => promiseTimeout(0, { test: 'hi' }),
            set: ({ value }) => {
                saved1$.set(value);
            },
            persist: {
                name: persistName1,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);
        syncObservable(obs$, {
            set: ({ value }) => {
                saved2$.set(value);
            },
            persist: {
                name: persistName2,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);

        expect(obs$.get()).toEqual({ test: 'hi' });
        expect(syncState(obs$).isLoaded.get()).toEqual(false);

        await promiseTimeout(0);

        expect(await when(saved2$)).toEqual({ test: 'hi' });
        expect(saved1$.peek()).toEqual(undefined);
    });
    test('loads from multiple persists with async initialize', async () => {
        class StorageWithAsync extends ObservablePersistLocalStorage implements ObservablePersistPlugin {
            public initialize(): Promise<void> {
                return promiseTimeout(0);
            }
        }
        const persistName1 = getPersistName();
        const persistName2 = getPersistName();
        localStorage.setItem(persistName1, '{"test":"hi"}');
        localStorage.setItem(persistName2, '{"test":"hi"}');
        localStorage.setItem(persistName2 + '__m', '{"pending":{"":{"p":{"test":"hello"},"t":[],"v":{"test":"hi"}}}}');
        const obs$ = observable({});
        const saved1$ = observable(undefined);
        const saved2$ = observable(undefined);

        syncObservable(obs$, {
            get: () => promiseTimeout(0, { test: 'hello' }),
            set: ({ value }) => {
                saved1$.set(value);
            },
            persist: {
                name: persistName1,
                plugin: StorageWithAsync,
            },
        } as SyncedOptions);
        expect(syncState(obs$).isLoaded.get()).toEqual(false);
        syncObservable(obs$, {
            set: ({ value }) => {
                saved2$.set(value);
            },
            persist: {
                name: persistName2,
                plugin: StorageWithAsync,
            },
        } as SyncedOptions);

        await when(syncState(obs$).isPersistLoaded);

        expect(syncState(obs$).isLoaded.get()).toEqual(false);
        expect(obs$.get()).toEqual({ test: 'hi' });
        expect(syncState(obs$).isLoaded.get()).toEqual(false);

        await when(syncState(obs$).isLoaded);

        expect(syncState(obs$).isLoaded.get()).toEqual(true);
        expect(obs$.get()).toEqual({ test: 'hello' });
    });
});
describe('onBeforeGet', () => {
    test('reset cache in onBeforeGet', async () => {
        const persistName = getPersistName();
        localStorage.setItem(persistName, '{"id1":{"id":"id1","test":"hi"},"id2":{"id":"id2","test":"hello"}}');
        localStorage.setItem(persistName + '__m', JSON.stringify({ lastSync: 1000 }));
        const obs$ = observable();
        syncObservable(obs$, {
            get: () => ({
                id3: {
                    id: 'id3',
                    test: 'yo',
                },
            }),
            mode: 'merge',
            onBeforeGet: ({ lastSync, resetCache }) => {
                if (lastSync! > 0) {
                    resetCache();
                }
            },
            persist: {
                name: persistName,
                plugin: ObservablePersistLocalStorage,
            },
        } as SyncedOptions);

        expect(obs$.get()).toEqual({ id3: { id: 'id3', test: 'yo' } });
    });
});
describe('isSyncEnabled', () => {
    test('isSyncEnabled disables get and set', async () => {
        const obs$ = observable<Record<string, { id: string; test: string }>>();
        const ev$ = event();
        let gets = 0;
        const sets$ = observable(0);
        const state$ = syncObservable(obs$, {
            get: () => {
                gets++;
                ev$.get();
                return {
                    id1: {
                        id: 'id1',
                        test: 'hi',
                    },
                };
            },
            set: () => {
                sets$.set((v) => v + 1);
            },
        } as SyncedOptions);

        expect(obs$.get()).toEqual({
            id1: {
                id: 'id1',
                test: 'hi',
            },
        });
        expect(gets).toEqual(1);
        expect(sets$.get()).toEqual(0);

        obs$.id1.test.set('hello');

        await when(() => sets$.get() === 1);

        expect(gets).toEqual(1);
        expect(sets$.get()).toEqual(1);

        ev$.fire();
        obs$.get();

        expect(gets).toEqual(2);
        expect(sets$.get()).toEqual(1);

        state$.isSyncEnabled.set(false);

        obs$.id1.test.set('yo');

        await promiseTimeout(0);

        expect(gets).toEqual(2);
        expect(sets$.get()).toEqual(1);

        ev$.fire();

        expect(gets).toEqual(2);
        expect(sets$.get()).toEqual(1);
    });
});
describe('synced is observer', () => {
    test('synced runs once when not calling get', () => {
        const num$ = observable(0);
        let runs = 0;
        const obs$ = observable(() =>
            synced({
                get: () => {
                    runs++;
                    return runs;
                },
            }),
        );
        expect(obs$.get()).toEqual(1);
        expect(runs).toEqual(1);
        num$.set(1);
        expect(obs$.get()).toEqual(1);
        expect(runs).toEqual(1);
    });
    test('synced is observer', () => {
        const num$ = observable(0);
        let runs = 0;
        const obs$ = observable(() =>
            synced({
                get: () => {
                    runs++;
                    return num$.get();
                },
            }),
        );
        expect(obs$.get()).toEqual(0);
        expect(runs).toEqual(1);
        num$.set(1);
        expect(obs$.get()).toEqual(1);
        expect(runs).toEqual(2);
    });
    test('synced is observer (2)', () => {
        const num$ = observable(0);
        let runs = 0;
        const obs$ = observable(() =>
            synced({
                get: () => {
                    runs++;
                    return num$.get();
                },
            }),
        );
        let latestValue = 0;
        observe(() => {
            latestValue = obs$.get();
        });
        expect(obs$.get()).toEqual(0);
        expect(latestValue).toEqual(0);
        expect(runs).toEqual(1);
        num$.set(1);
        expect(obs$.get()).toEqual(1);
        expect(latestValue).toEqual(1);
        expect(runs).toEqual(2);
    });
    test('syncObservable is observer', () => {
        const num$ = observable(0);
        let runs = 0;
        const obs$ = observable();
        syncObservable(
            obs$,
            synced({
                get: () => {
                    runs++;
                    return num$.get();
                },
            }),
        );
        expect(obs$.get()).toEqual(0);
        expect(runs).toEqual(1);
        num$.set(1);
        expect(obs$.get()).toEqual(1);
        expect(runs).toEqual(2);
    });
    test('syncedCrud is observer', async () => {
        const num$ = observable(0);
        let runs = 0;
        const obs$ = observable(
            syncedCrud({
                list: () => {
                    runs++;
                    return [{ id: 'id1', num: num$.get() }];
                },
                as: 'object',
            }),
        );
        let latestValue = 0;
        observe(() => {
            latestValue = obs$.id1.num.get();
        });

        await promiseTimeout(0);
        expect(obs$.id1.num.get()).toEqual(0);
        expect(latestValue).toEqual(0);
        expect(runs).toEqual(1);
        num$.set(1);
        expect(runs).toEqual(2);
        await promiseTimeout(0);
        expect(obs$.id1.num.get()).toEqual(1);
        expect(latestValue).toEqual(1);
    });
});
describe('acting like query', () => {
    test('query shape', () => {
        const profile$ = observable({
            data: synced({
                get: () => ({ test: 'hi' }),
            }),
            state: () => syncState(profile$.data),
        });
        expect(profile$.data.get()).toEqual({ test: 'hi' });
        expect(profile$.state.isLoaded.get()).toEqual(true);
    });
});

describe('local save transforms', () => {
    for (const invalid of ['x', 'serialized', null, {}, { row: 'x' }, { row: { x: 1, y: 2 } }]) {
        test(`rejects malformed nested result ${JSON.stringify(invalid)} and recovers`, async () => {
            const name = getPersistName();
            const initial = JSON.stringify({ row: { d: 0 }, keep: true });
            localStorage.setItem(name, initial);
            const obs = observable({ row: { d: 0 }, keep: false });
            const errors: Error[] = [];
            const inputs: unknown[] = [];
            const state = syncObservable(obs, {
                persist: {
                    name,
                    plugin: new ObservablePersistLocalStorage(),
                    transform: {
                        save: async (value) => {
                            inputs.push(value);
                            return value.row.d === 1 ? invalid : value;
                        },
                    },
                },
                onError: (error) => errors.push(error),
            });
            await when(state.isPersistLoaded);
            obs.row.d.set(1);
            await promiseTimeout(0);
            expect(errors).toHaveLength(1);
            expect(errors[0].message).toContain('single path');
            expect(state.error.peek()).toBe(errors[0]);
            expect(localStorage.getItem(name)).toBe(initial);

            obs.row.d.set(2);
            await promiseTimeout(0);
            expect(inputs).toEqual([{ row: { d: 1 } }, { row: { d: 2 } }]);
            expect(JSON.parse(localStorage.getItem(name)!)).toEqual({ row: { d: 2 }, keep: true });
        });
    }
    test('an invalid nested save cannot erase an earlier async root save', async () => {
        const name = getPersistName();
        let release!: () => void;
        const held = new Promise<void>((resolve) => {
            release = resolve;
        });
        const obs = observable({ d: 0, keep: true });
        const state = syncObservable(obs, {
            persist: {
                name,
                plugin: new ObservablePersistLocalStorage(),
                transform: {
                    save: async (value) => {
                        const encoded = JSON.stringify(value);
                        if (value.d === 1) await held;
                        return encoded;
                    },
                },
            },
        });
        await when(state.isPersistLoaded);
        obs.set({ d: 1, keep: true });
        await promiseTimeout(0);
        obs.d.set(2);
        await promiseTimeout(0);
        release();
        await promiseTimeout(0);
        expect(state.error.peek()?.message).toContain('persist.transform.save');
        expect(JSON.parse(localStorage.getItem(name)!)).toBe(JSON.stringify({ d: 1, keep: true }));
    });
    test('invalid patches leave the table intact and subsequent renamed patches still apply', async () => {
        const name = getPersistName();
        const initial = JSON.stringify({ saved: 1, keep: true });
        localStorage.setItem(name, initial);
        const errors: Error[] = [];
        const obs = observable({ d: 0, keep: false });
        const inputs: unknown[] = [];
        const state = syncObservable(obs, {
            persist: {
                name,
                plugin: new ObservablePersistLocalStorage(),
                transform: {
                    load: ({ saved, keep }) => ({ d: saved, keep }),
                    save: (v) => {
                        inputs.push(v);
                        return v.d === 2 ? JSON.stringify(v) : { saved: v.d };
                    },
                },
            },
            onError: (error) => errors.push(error),
        });
        await when(state.isPersistLoaded);
        obs.d.set(2);
        await promiseTimeout(0);
        expect(errors[0].message).toContain('single path');
        expect(state.error.peek()).toBe(errors[0]);
        expect(localStorage.getItem(name)).toBe(initial);
        obs.d.set(3);
        await promiseTimeout(0);
        expect(inputs).toEqual([{ d: 2 }, { d: 3 }]);
        expect(JSON.parse(localStorage.getItem(name)!)).toEqual({ saved: 3, keep: true });
    });
});
