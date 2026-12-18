import {useEffect, useRef, useState} from 'react';
import {CAT} from './catalog.ts';
import {DesignTable} from './design-table.tsx';
import {sameLayout} from './edit.ts';
import {htmlLang, tr} from './i18n.ts';
import {changeLibrary, copyName, LIBRARY_PREFIX, NAME_LIMIT, readLibrary} from './library.ts';
import type {LibraryChange} from './library.ts';
import {snapshot, state} from './state.ts';
import type {Layout} from './types.ts';

type Notice = 'librarySaved' | 'libraryDeleted' | 'libraryOpened' | 'libraryRenamed' | 'libraryUpdated';
type Failure = Extract<ReturnType<typeof changeLibrary>, {ok: false}>['error'];

export function LibraryPanel({onOpen}: {onOpen(layout: Layout): void}){
  const [library, setLibrary] = useState(readLibrary);
  const [id, setId] = useState(library.designs[0]?.id ?? '');
  const [revision, setRevision] = useState<number | null>(null);
  const [otherId, setOtherId] = useState('');
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'create' | 'rename' | 'copy'>('create');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const {designs} = library;
  const selected = designs.find(d => d.id === id) ?? designs[0];
  const other = designs.find(d => d.id === otherId && d !== selected);
  const index = revision ?? (selected?.versions.length ?? 0) - 1;
  const version = selected?.versions[index];
  const older = selected && index !== selected.versions.length - 1;

  useEffect(() => {
    const sync = (ev: StorageEvent) => {
      if (ev.key !== null && !ev.key.startsWith(LIBRARY_PREFIX)) return;
      const next = readLibrary();
      const target = next.designs.find(d => d.id === selected?.id);
      setLibrary(next);
      // A different design can jump to the top of the most-recent list. Keep the
      // current target and any in-progress duplicate or rename unless it changed.
      setId(target?.id ?? next.designs[0]?.id ?? '');
      if (!target || target.raw !== selected.raw){
        setRevision(null);
        if (mode !== 'create') setName('');
        setMode('create');
      }
      setNotice('libraryUpdated');
      setError(null);
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [selected, mode]);

  function choose(next: string){
    setId(next);
    setRevision(null);
    setOtherId('');
    setNotice(null);
    setError(null);
  }
  function commit(change: LibraryChange, success: Notice){
    const result = changeLibrary(change);
    setNotice(null);
    if (!result.ok){
      setError(result.error);
      if (result.error === 'libraryConflict'){
        setLibrary(readLibrary());
        if (mode !== 'create') setName('');
        setMode('create');
        setRevision(null);
      }
      return;
    }
    setLibrary(readLibrary());
    choose(result.id);
    setNotice(success);
    if (change.kind === 'create' || change.kind === 'rename'){
      setMode('create');
      setName('');
    }
  }
  useEffect(() => {
    if (mode !== 'create'){
      input.current?.focus();
      input.current?.select();
    }
  }, [mode]);
  function editName(next: typeof mode){
    setMode(next);
    setName(next === 'create' ? '' : next === 'copy' ? copyName(designs, selected.name) : selected.name);
    setNotice(null);
    setError(null);
  }
  function open(layout: Layout){
    if (!state.ui.preview && !sameLayout(snapshot(), layout) && !window.confirm(tr('libraryReplace'))) return;
    onOpen(layout);
    setError(null);
    setNotice('libraryOpened');
  }
  const title = mode === 'rename' ? 'libraryRename' : mode === 'copy' ? 'libraryCopy' : 'libraryNew';
  return (
    <section id="library" aria-labelledby="libraryTitle">
      <h2 id="libraryTitle">{tr('libraryTitle')}</h2>
      <div className="energy">
        <p className="sub">{tr('libraryHint')}</p>
        {library.unavailable && <p role="alert">{tr('libraryUnavailable')} <button onClick={() => setLibrary(readLibrary())}>{tr('libraryRetry')}</button></p>}
        {library.skipped > 0 && <p role="alert">{tr('librarySkipped', {n: library.skipped})}</p>}
        <form onSubmit={ev => {
          ev.preventDefault();
          if (mode === 'rename') commit({kind: 'rename', name, design: selected}, 'libraryRenamed');
          else commit({kind: 'create', name, layout: mode === 'copy' ? version.layout : snapshot()}, 'librarySaved');
        }}>
          <label htmlFor="libraryName">{tr(title)}</label>
          <div className="row">
            <input ref={input} type="text" id="libraryName" maxLength={NAME_LIMIT} autoComplete="off"
              value={name} placeholder={tr('libraryPlaceholder')} onChange={ev => {setName(ev.target.value); setError(null); setNotice(null);}} />
            <button type="submit" className="primary" id="librarySave" disabled={!name.trim() || library.unavailable}>
              {tr(mode === 'create' ? 'librarySave' : title)}
            </button>
            {mode !== 'create' && <button type="button" onClick={() => editName('create')}>{tr('libraryCancel')}</button>}
          </div>
        </form>
        {error && <p role="alert">{tr(error)}</p>}
        {notice && <p role="status">{tr(notice)}</p>}
        {selected && version && <>
          <div className="library-pick">
            <label>{tr('librarySelected', {n: designs.length})}
              <select id="libraryList" value={selected.id} disabled={mode !== 'create'} onChange={ev => choose(ev.target.value)}>
                {designs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label>{tr('libraryHistory')}
              <select id="libraryHistory" value={index} disabled={mode !== 'create'} onChange={ev => {
                setRevision(Number(ev.target.value)); setNotice(null); setError(null);
              }}>
                {selected.versions.map((v, i) => <option key={i} value={i}>
                  {tr('libraryVersion', {n: i + 1, at: new Date(v.at).toLocaleString(htmlLang(), {dateStyle: 'medium', timeStyle: 'short'})})}
                  {i === selected.versions.length - 1 ? ' · ' + tr('libraryLatest') : ''}
                </option>).reverse()}
              </select>
            </label>
            <p className="sub">{tr('libraryStats', {n: version.layout.list.length, gpus: version.layout.list.reduce(
              (sum, [type]) => sum + (CAT[type].gpus ?? 0), 0), u: version.layout.u})}</p>
          </div>
          {mode === 'create' && <>
            <div className="row">
              <button id="libraryOpen" className="primary" onClick={() => open(version.layout)}>{tr(older ? 'libraryRestore' : 'libraryOpen')}</button>
              <button id="libraryAppend" onClick={() => commit({kind: 'append', design: selected, layout: snapshot()}, 'librarySaved')}>{tr('libraryAppend')}</button>
            </div>
            <div className="row library-manage">
              <button id="libraryCopy" onClick={() => editName('copy')}>{tr('libraryCopy')}</button>
              <button id="libraryRename" onClick={() => editName('rename')}>{tr('libraryRename')}</button>
              <button id="libraryDelete" onClick={() => {
                if (window.confirm(tr('libraryDeleteConfirm', {name: selected.name})))
                  commit({kind: 'delete', design: selected}, 'libraryDeleted');
              }}>{tr('libraryDelete')}</button>
            </div>
            {designs.length > 1 && <label>{tr('libraryCompare')}
              <select id="libraryCompare" value={other?.id ?? ''} onChange={ev => setOtherId(ev.target.value)}>
                <option value="">{tr('libraryChoose')}</option>
                {designs.filter(d => d !== selected).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>}
            {other && <div id="libraryResults">
              <DesignTable left={version.layout} right={other.versions.at(-1)!.layout} energy={state.energy}
                leftName={selected.name} rightName={other.name} />
              <p className="sub">{tr('libraryDelta')}</p>
            </div>}
          </>}
        </>}
      </div>
    </section>
  );
}
