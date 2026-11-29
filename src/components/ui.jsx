import { ChevronLeft, RotateCw } from 'lucide-react';
import { useNav } from '../nav/Navigator.jsx';

export function IconButton({ icon: Icon, label, onClick, size = 22, className = '', ...rest }) {
  return (
    <button type="button" className={`icon-btn ${className}`} aria-label={label} title={label} onClick={onClick} {...rest}>
      <Icon size={size} strokeWidth={1.8} aria-hidden="true" />
    </button>
  );
}

// Rounded-rectangle widget
export function Card({ children, onClick, className = '', label, ...rest }) {
  if (onClick) {
    return (
      <button type="button" className={`card card-button ${className}`} onClick={onClick} aria-label={label} {...rest}>
        {children}
      </button>
    );
  }
  return (
    <section className={`card ${className}`} aria-label={label} {...rest}>
      {children}
    </section>
  );
}

// Horizontal capsule button
export function Pill({ children, active, onClick, icon: Icon, variant = 'default', className = '', ...rest }) {
  return (
    <button
      type="button"
      className={`pill pill-${variant} ${active ? 'is-active' : ''} ${className}`}
      aria-pressed={active === undefined ? undefined : active}
      onClick={onClick}
      {...rest}
    >
      {Icon && <Icon size={18} strokeWidth={1.8} aria-hidden="true" />}
      <span>{children}</span>
    </button>
  );
}

export function PillGroup({ options, value, onChange, label }) {
  return (
    <div className="pill-group" role="group" aria-label={label}>
      {options.map((o) => (
        <Pill key={String(o.id)} active={value === o.id} onClick={() => onChange(o.id)} variant="small">
          {o.label}
        </Pill>
      ))}
    </div>
  );
}

// Sub-screen header with a back button in the top-left
export function ScreenHeader({ title, onBack }) {
  const nav = useNav();
  return (
    <div className="screen-header">
      <IconButton icon={ChevronLeft} label="뒤로가기" onClick={onBack || nav.back} size={26} />
      <h2>{title}</h2>
    </div>
  );
}

export function SectionTitle({ children, aside }) {
  return (
    <div className="section-title">
      <h3>{children}</h3>
      {aside}
    </div>
  );
}

// Circle whose border fills clockwise from 12 o'clock
export function Ring({ value, size = 92, stroke = 8, label }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const empty = value === null || value === undefined;
  const pct = empty ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={label || (empty ? '기록 없음' : `${pct}%`)}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} className="ring-track" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className="ring-fill"
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="ring-value" aria-hidden="true">
        <span className="ring-num" style={{ fontSize: Math.round(size * 0.27) }}>{empty ? '–' : pct}</span>
        {!empty && (
          <span className="ring-pct" style={{ fontSize: Math.round(size * 0.15) }}>
            %
          </span>
        )}
      </span>
    </div>
  );
}

export function Empty({ children }) {
  return <p className="empty">{children}</p>;
}

// Loading placeholder: gray shapes laid out like the screen that is coming, with a soft shimmer.
// variant: 'status' (현황 cards), 'add' (루틴 + 운동일지), 'list' (rows with a round icon), 'lines' (inside a card)
const SK_CARDS = { status: [128, 190, 76], add: [150, 380] };
export function Skeleton({ variant = 'lines' }) {
  return (
    <div className={`skeleton skeleton-${variant}`} role="status" aria-label="불러오는 중…">
      {SK_CARDS[variant]?.map((h, i) => <span key={i} className="sk sk-card" style={{ height: h }} />)}
      {variant === 'status' && (
        <span className="sk-grid">
          <span className="sk sk-tile" />
          <span className="sk sk-tile" />
          <span className="sk sk-tile" />
        </span>
      )}
      {variant === 'list' &&
        [0, 1, 2, 3, 4].map((i) => (
          <span key={i} className="sk-row">
            <span className="sk sk-circle" />
            <span className="sk-lines">
              <span className="sk sk-line" style={{ width: `${70 - i * 6}%` }} />
              <span className="sk sk-line sk-short" />
            </span>
          </span>
        ))}
      {variant === 'lines' && (
        <span className="sk-lines">
          <span className="sk sk-line" style={{ width: '58%' }} />
          <span className="sk sk-line" />
          <span className="sk sk-line sk-short" />
        </span>
      )}
    </div>
  );
}

// Something could not be loaded: the reason and a 다시 시도 button.
export function LoadError({ message, onRetry }) {
  return (
    <div className="load-error" role="alert">
      <p className="muted small">{message || '불러오지 못했습니다'}</p>
      {onRetry && <Pill icon={RotateCw} className="small-pill" onClick={onRetry}>다시 시도</Pill>}
    </div>
  );
}

// Change label like "+5kg (10%)": green when up, red when down (grey when neutral).
// No percentage when there is none (pct null, e.g. starting from 0).
export function Delta({ diff, pct, unit = 'kg', format, neutral = false }) {
  const dir = neutral ? 'flat' : diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
  const sign = diff > 0 ? '+' : diff < 0 ? '-' : '±';
  const value = format ? format(Math.abs(diff)) : `${Math.abs(diff)}${unit}`;
  const hasPct = typeof pct === 'number' && Number.isFinite(pct);
  return (
    <span className={`delta delta-${dir}`}>
      {sign}
      {value}
      {hasPct && ` (${Math.abs(pct)}%)`}
    </span>
  );
}
