// 주간 평균 체중: this week's average vs last week's, judged against healthy loss (0.5–1% of body weight a week).
import { useMemo, useState } from 'react';
import { CalendarRange, ChevronDown, ChevronRight, ChevronUp } from 'lucide-react';
import { Card, Delta, Empty, ScreenHeader } from '../../components/ui.jsx';
import LineChart from '../../components/LineChart.jsx';
import { useNav } from '../../nav/Navigator.jsx';
import { addDays, formatLogDate } from '../../shared/date.js';
import { RATE_TEXT, judgeChange, weeklyWeightSummary } from '../../shared/weeklyWeight.js';
import { useStatus } from './useStatus.js';

const md = (d) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;
export const weekLabel = (weekStart) => `${md(weekStart)}~${md(addDays(weekStart, 6))}`;

function useWeekly(weeks = 12) {
  const s = useStatus();
  const summary = useMemo(
    () => weeklyWeightSummary(s.bodyWeights, { today: s.today, goalKg: s.goalWeight, weeks }),
    [s.bodyWeights, s.today, s.goalWeight, weeks],
  );
  return { s, summary };
}

function RateBadge({ rate }) {
  return <span className={`rate-badge rate-${rate}`}>{RATE_TEXT[rate]}</span>;
}

/** Notes that keep a single number in context. */
function Hints({ summary, s }) {
  const { compare, noise, early, healthy, goal } = summary;
  return (
    <>
      {noise && (
        <p className="muted small hint-line">
          오늘은 {noise.dayDiff > 0 ? '+' : '-'}
          {s.fmtW(Math.abs(noise.dayDiff))} 움직였지만 수분·나트륨·장 속 음식 때문에 하루 1~3kg은 흔들려요. 추세는 주간 평균을 보세요.
        </p>
      )}
      {early && goal === 'lose' && <p className="muted small hint-line">처음 1~2주의 감소는 대부분 수분과 글리코겐이에요. 3주째부터 지방 감소가 대부분이 됩니다.</p>}
      {compare?.rate === 'fast' && <p className="warn-text small hint-line">주당 체중의 1%보다 빠른 감량은 근육 손실과 관련이 있어요. 섭취를 조금 늘려 보세요.</p>}
      {compare?.rate === 'up' && goal === 'lose' && (
        <p className="muted small hint-line">평균이 올랐어요. 나트륨·탄수화물·운동 후 염증이나 생리 주기로 1~2주 수분이 늘 수도 있으니 다음 주 평균까지 보세요.</p>
      )}
      {goal === 'lose' && (
        <p className="muted tiny hint-line">
          건강한 감량: 주당 {s.fmtW(healthy.minKg)}~{s.fmtW(healthy.maxKg)} (체중의 0.5~1%)
        </p>
      )}
    </>
  );
}

// 현황 card
export function WeeklyWeightCard() {
  const nav = useNav();
  const { s, summary } = useWeekly(12);
  if (!summary) {
    return (
      <Card className="row-card" label="주간 평균 체중">
        <CalendarRange size={28} strokeWidth={1.8} aria-hidden="true" />
        <div className="grow">
          <h3>주간 평균 체중</h3>
          <p className="muted small">매일 같은 시간에 몸무게를 기록하면 주간 평균을 계산해요</p>
        </div>
      </Card>
    );
  }
  const { thisWeek, lastWeek, compare } = summary;
  const older = compare && compare.to !== thisWeek;
  return (
    <Card className="weekly-weight" label="주간 평균 체중">
      <div className="ww-head">
        <CalendarRange size={22} strokeWidth={1.8} aria-hidden="true" />
        <h3 className="grow">주간 평균 체중</h3>
        <button type="button" className="link-btn ww-more" onClick={() => nav.push('weeklyWeight')}>
          주별 평균 보기 <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="ww-weeks">
        <div>
          <span className="muted small">이번 주</span>
          <strong className="big">{thisWeek ? s.fmtW(thisWeek.avg) : '–'}</strong>
          <span className="muted tiny">{thisWeek ? `${thisWeek.count}/7일 기록` : '기록 없음'}</span>
        </div>
        <div>
          <span className="muted small">지난주</span>
          <strong className="big">{lastWeek ? s.fmtW(lastWeek.avg) : '–'}</strong>
          <span className="muted tiny">{lastWeek ? `${lastWeek.count}/7일 기록` : '기록 없음'}</span>
        </div>
      </div>
      {compare ? (
        <div className="ww-change">
          <Delta diff={s.toUnit(compare.diff)} pct={compare.pct} unit={s.unit} neutral />
          <RateBadge rate={compare.rate} />
          {older && (
            <p className="muted tiny">
              이번 주 기록이 3일 미만이라 {weekLabel(compare.from.weekStart)}와 {weekLabel(compare.to.weekStart)}를 비교했어요
            </p>
          )}
        </div>
      ) : (
        <p className="muted small">두 주 이상 기록하면 주간 변화를 보여드려요</p>
      )}
      <Hints summary={summary} s={s} />
    </Card>
  );
}

// Detail: weekly averages graph + every week with its days (tap a week).
export function WeeklyWeightScreen() {
  const { s, summary } = useWeekly(26);
  const [open, setOpen] = useState(null);
  if (!summary) return <><ScreenHeader title="주간 평균 체중" /><Empty>몸무게 기록이 없습니다</Empty></>;
  const rows = summary.rows;
  const points = rows.map((r) => ({ date: r.weekStart, value: s.toUnit(r.avg) }));
  const withChange = rows.map((r, i) => {
    const prev = rows[i - 1];
    const adjacent = prev && prev.weekStart === addDays(r.weekStart, -7);
    return { ...r, change: adjacent ? judgeChange(prev.avg, r.avg, summary.goal) : null };
  });
  return (
    <>
      <ScreenHeader title="주간 평균 체중" />
      <div className="screen-body">
        <Card label="주간 평균 그래프">
          <LineChart points={points} from={rows[0].weekStart} to={rows.at(-1).weekStart} label="주간 평균 체중 그래프" />
          <Hints summary={summary} s={s} />
        </Card>
        <Card label="주별 평균">
          <ul className="ww-list">
            {[...withChange].reverse().map((r) => {
              const isOpen = open === r.weekStart;
              return (
                <li key={r.weekStart}>
                  <button
                    type="button"
                    className="ww-row"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : r.weekStart)}
                    aria-label={`${weekLabel(r.weekStart)} 평균 ${s.fmtW(r.avg)}`}
                  >
                    <span className="grow">
                      <span className="strong">{weekLabel(r.weekStart)}</span>
                      <span className="muted tiny block">{r.count}/7일 기록</span>
                    </span>
                    <span className="ww-avg strong">{s.fmtW(r.avg)}</span>
                    <span className="ww-delta">
                      {r.change ? <Delta diff={s.toUnit(r.change.diff)} pct={r.change.pct} unit={s.unit} neutral /> : <span className="muted tiny">–</span>}
                    </span>
                    {isOpen ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
                  </button>
                  {isOpen && (
                    <div className="ww-days">
                      {r.change && <RateBadge rate={r.change.rate} />}
                      <table>
                        <tbody>
                          {r.entries.map((e) => (
                            <tr key={e.date}>
                              <td>{formatLogDate(e.date)}</td>
                              <td className="num">{s.fmtW(e.kg)}</td>
                            </tr>
                          ))}
                          <tr className="ww-total">
                            <td>주간 평균</td>
                            <td className="num">{s.fmtW(r.avg)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    </>
  );
}
