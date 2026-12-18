import {useState} from 'react';
import {DesignTable} from './design-table.tsx';
import {tr} from './i18n.ts';
import {snapshot, state} from './state.ts';
import type {Actions} from './ui.tsx';

type PinActions = Pick<Actions, 'pinDesign' | 'clearPinned' | 'swapPinned' | 'pinFromLink'>;

export function PinnedPanel({actions}: {actions: PinActions}){
  const {pinned, designs: notice} = state.ui;
  const [link, setLink] = useState('');
  if (state.ui.mode !== 'design') return null;
  return (
    <>
      <h2>{tr('hDesigns')}</h2>
      <p className="sub">{tr('designsIntro')}</p>
      <div className="energy" id="designs" data-pinned={pinned ? pinned.layout.list.length : undefined}>
        {pinned ? (
          <DesignTable left={pinned.layout} right={snapshot()} energy={state.energy}
            leftName={tr('designsPinnedCol')} rightName={tr('designsCurrentCol')} />
        ) : <p className="sub">{tr('designsEmpty')}</p>}
        {pinned && <p className="sub" id="designsFrom">{tr(pinned.from === 'link' ? 'designsFromLink' : 'designsFromPin', {at: pinned.at})}</p>}
        <div className="row" style={{marginTop: 8}}>
          <button type="button" id="designsPin" onClick={() => actions.pinDesign()} disabled={!state.items.size}>{tr(pinned ? 'designsRepin' : 'designsPin')}</button>
          {pinned && <button type="button" id="designsSwap" onClick={() => actions.swapPinned()}>{tr('designsSwap')}</button>}
          {pinned && <button type="button" id="designsClear" onClick={() => actions.clearPinned()}>{tr('designsClear')}</button>}
        </div>
        <form className="row" style={{marginTop: 8}} onSubmit={e => { e.preventDefault(); if (link.trim()){ actions.pinFromLink(link); setLink(''); } }}>
          <input id="designsLink" type="url" inputMode="url" placeholder={tr('designsLinkPlaceholder')} aria-label={tr('designsLinkLabel')}
            value={link} onChange={e => setLink(e.target.value)} style={{flex: 1, minWidth: 0}} />
          <button type="submit" id="designsLinkGo" disabled={!link.trim()}>{tr('designsLinkGo')}</button>
        </form>
        {notice.text && <p className="sub" id="designsMsg" role="status">{notice.text}</p>}
        {notice.warnings.length > 0 && <ul className="sub">{notice.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
      </div>
      <p className="sub" style={{marginTop: 6}}>{tr('designsNote')}</p>
    </>
  );
}
