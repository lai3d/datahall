import {srcTitle, tr} from './i18n.ts';
import type {MessageKey} from './i18n.ts';
import type {CatalogItem, RangeField} from './types.ts';

// Where a device's figures come from (catalog.json sources): linked titles with their type, the ranges the sources give, and when they were last checked.
// Publisher names and titles stay in their original language
const SOURCE_TYPE = {official: 'srcOfficial', reported: 'srcReported', estimate: 'srcEstimate'} as const;
// What each sourced figure is called and how its range reads, so a range never shows a raw field name
const RANGE_LABEL = {kw: 'rowPower', gpus: 'rowGpu', liq: 'rowCooling', liqCool: 'rowLiquidCap', airCool: 'rowAirCap',
  dist: 'rowDistCap', ports: 'rowPorts', ovh: 'rowOverhead', cap: 'rowPrice'} as const satisfies Record<RangeField, MessageKey>;
const rangeValue = (field: RangeField, lo: number, hi: number): string =>
  field === 'cap' ? tr('rangeCap', {lo, hi})
    : field === 'liq' ? tr('rangePct', {lo: Math.round(lo * 100), hi: Math.round(hi * 100)})
    : field === 'gpus' || field === 'ports' ? tr('rangeCount', {lo, hi})
    : tr('rangeKw', {lo, hi});
// compact: publisher names only (details panel); the full titles are in the methodology dialog and in each link's title
export function SourceList({t, compact = false}: {t: Pick<CatalogItem, 'sources' | 'ranges'>; compact?: boolean}){
  const checked = t.sources.map(s => s.checked).sort().at(-1);
  const ranges = Object.entries(t.ranges ?? {}).map(([f, [lo, hi]]) => tr('rangeField', {label: tr(RANGE_LABEL[f as RangeField]), range: rangeValue(f as RangeField, lo, hi)}));
  return (
    <p className="src sources">
      {tr('methodSources')}{' '}
      {t.sources.map((s, i) => (
        <span key={i}>
          {i > 0 && tr('listSep')}
          {s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer" title={s.title}>{compact ? s.publisher : `${s.publisher}: ${s.title}`}</a> : compact ? tr('srcOwnEstimate') : srcTitle(s)}
          {' '}({[s.date, tr(SOURCE_TYPE[s.type])].filter(Boolean).join(', ')})
        </span>
      ))}
      {ranges.length > 0 && <>{tr('listSep')}{tr('rangeLabel', {ranges: ranges.join(tr('listSep'))})}</>}
      {checked && <>{tr('listSep')}{tr('srcChecked', {date: checked})}</>}
    </p>
  );
}
