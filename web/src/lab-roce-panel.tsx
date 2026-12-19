// The RoCE exercise of the practice lab: how many switches run lossless RoCE and how many planned ports follow adaptive
// routing. It names no switch, so finding the two that differ is the exercise. Five cases break different settings
import {tr} from './i18n.ts';
import {checkRoce, type Sim} from './lab-sim.ts';

export function RoceExercise({sim, inspect, next}: {sim: Sim; inspect(cmd: string): void; next(): void}){
  const c = checkRoce(sim);
  return <>
    <p id="simGoal" role="status" data-complete={c.complete}>{tr(c.complete ? 'simRoceDone' : 'simRoceGoal', c)}</p>
    <div id="simChecks" className="row">
      {['nv show qos roce', 'nv show router adaptive-routing', 'nv config show -o commands'].map(cmd =>
        <button type="button" key={cmd} onClick={() => inspect(cmd)}>{cmd}</button>)}
      <button type="button" id="simRoceNext" onClick={next}>{tr('simRoceNext')}</button>
    </div>
    {!c.complete && <details>
      <summary>{tr('simHint')}</summary>
      <p>{tr('simRoceHint')}</p>
    </details>}
    <p className="sub">{tr('simRoceLimits')}</p>
  </>;
}
