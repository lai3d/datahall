import {useState, type ReactNode} from 'react';
import {tr} from './i18n.ts';
import type {PracticeMode} from './lab-config.ts';

interface ExerciseGroup {
  name: string;
  description: string;
  options: [PracticeMode, string][];
}

// Both the picker and the guide use the same available groups. Neither needs the current fault.
export function exerciseGroups(hasUplink: boolean, hasHostPair: boolean, starter = false): ExerciseGroup[]{
  const groups: ExerciseGroup[] = [{
    name: tr('simBasicsGroup'), description: tr('simBasicsGuide'),
    options: [['ready', tr('simReady')], ['empty', tr('simEmpty')]],
  }];
  if (hasUplink) groups.push({
    name: tr('simGuidedGroup'), description: tr('simGuidedGuide'),
    options: [
      ['repair', tr('simRepair')],
      ['missing-peer', tr('simMissingPeer')],
      ['missing-local-as', tr('simMissingLocalAs')],
      ['disabled-uplink', tr('simDisabledUplink')],
      ['as-mismatch', tr('simAsMismatch')],
      ['missing-route', tr('simMissingRoute')],
      ['forward-route', tr('simForwardExercise')],
      ...(starter ? [['ecmp', tr('simEcmpTitle')] as [PracticeMode, string]] : []),
    ],
  }, {
    name: tr('simChallengesGroup'), description: tr('simChallengesGuide'),
    options: [
      ['challenge', tr('simChallenge')],
      ['route-challenge', tr('simRouteChallenge')],
      ['peer-challenge', tr('simPeerChallenge')],
      ['mixed', tr('simMixed')],
    ],
  });
  groups.push({
    name: hasHostPair ? tr('simProtocolsGroup') : 'RoCE',
    description: tr(hasHostPair ? 'simProtocolsGuide' : 'simRoceGuide'),
    options: hasHostPair ? [['evpn', tr('simEvpn')], ['evpn-l3', tr('simEvpnL3')], ['roce', tr('simRoce')]] : [['roce', tr('simRoce')]],
  });
  return groups;
}

export function ExerciseMenu({mode, hasUplink, hasHostPair, starter, select, children}: {
  mode: PracticeMode; hasUplink: boolean; hasHostPair: boolean; starter?: boolean; select(mode: PracticeMode): void; children: ReactNode;
}){
  const [open, setOpen] = useState(false);
  const groups = exerciseGroups(hasUplink, hasHostPair, starter);
  const active = groups.find(group => group.options.some(([value]) => value === mode))!;
  return <>
    <div className="row">
      <label htmlFor="simMode">{tr('simMode')}</label>
      <select id="simMode" aria-describedby="simModeDescription" value={mode} onChange={e => {
        setOpen(false);
        select(e.target.value as PracticeMode);
      }}>
        {groups.map(({name, options}) => <optgroup key={name} label={name}>
          {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </optgroup>)}
      </select>
      {children}
    </div>
    <p className="sub">
      <span id="simModeDescription"><strong>{active.name}</strong> · {active.description}</span>{' '}
      <button type="button" className="link" id="simCompareGoals" aria-expanded={open} aria-controls="simOtherGoals"
        onClick={() => setOpen(!open)}>{tr(open ? 'simHideGoals' : 'simCompareGoals')}</button>
    </p>
    <dl id="simOtherGoals" hidden={!open}>
      {groups.filter(group => group !== active).map(({name, description}) => <div key={name}>
        <dt>{name}</dt>
        <dd>{description}</dd>
      </div>)}
    </dl>
  </>;
}
