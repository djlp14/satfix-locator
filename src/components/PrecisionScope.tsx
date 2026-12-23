import type { GeoFix } from '../types';
import { bearingToCardinal, projectLocalOffsetMeters } from '../utils/coordinates';

interface PrecisionScopeProps {
  fix: GeoFix | null;
  track: GeoFix[];
  isAcquiring: boolean;
}

export function PrecisionScope({ fix, track, isAcquiring }: PrecisionScopeProps) {
  const cx = 180;
  const cy = 180;
  const maxRadius = 138;

  const accuracy = fix?.accuracy ?? 25;
  const scaleMeters = Math.max(accuracy * 1.4, 20);
  const accCircleRadius = fix ? Math.min((fix.accuracy / scaleMeters) * maxRadius, maxRadius) : 0;

  const recentTrack = fix ? track.slice(-40) : [];
  const trackPoints = fix
    ? recentTrack
        .map((pt) => {
          const { dx, dy } = projectLocalOffsetMeters(fix, pt);
          const x = cx + Math.max(-maxRadius, Math.min(maxRadius, (dx / scaleMeters) * maxRadius));
          const y = cy - Math.max(-maxRadius, Math.min(maxRadius, (dy / scaleMeters) * maxRadius));
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ')
    : '';

  const strokeColor =
    !fix
      ? '#6c7b7e'
      : fix.accuracy <= 15
      ? '#0f766e'
      : fix.accuracy <= 50
      ? '#b45309'
      : '#c2410c';

  const fillColor =
    !fix
      ? 'rgba(108, 123, 126, 0.08)'
      : fix.accuracy <= 15
      ? 'rgba(15, 118, 110, 0.14)'
      : fix.accuracy <= 50
      ? 'rgba(180, 83, 9, 0.14)'
      : 'rgba(194, 65, 12, 0.14)';

  const heading = fix?.heading;
  const hasHeading = heading !== null && heading !== undefined && Number.isFinite(heading);

  return (
    <div className="scope-wrapper">
      <svg
        className="scope-svg"
        viewBox="0 0 360 360"
        role="img"
        aria-label={
          fix
            ? `Precision scope centered on current fix with plus or minus ${Math.round(fix.accuracy)} meter accuracy radius`
            : 'Precision scope waiting for satellite signal fix'
        }
      >
        <defs>
          <radialGradient id="scopeBg" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#eef2ec" />
          </radialGradient>
        </defs>

        {/* Outer compass ring */}
        <circle cx={cx} cy={cy} r={maxRadius + 14} fill="url(#scopeBg)" stroke="#c7d0c5" strokeWidth="1.5" />

        {/* Range rings */}
        <circle cx={cx} cy={cy} r={maxRadius} fill="none" stroke="#d5ddd3" strokeWidth="1" />
        <circle cx={cx} cy={cy} r={maxRadius * 0.66} fill="none" stroke="#d5ddd3" strokeWidth="1" strokeDasharray="3 4" />
        <circle cx={cx} cy={cy} r={maxRadius * 0.33} fill="none" stroke="#d5ddd3" strokeWidth="1" strokeDasharray="3 4" />

        {/* Crosshairs */}
        <line x1={cx - maxRadius} y1={cy} x2={cx + maxRadius} y2={cy} stroke="#dce2da" strokeWidth="1" />
        <line x1={cx} y1={cy - maxRadius} x2={cx} y2={cy + maxRadius} stroke="#dce2da" strokeWidth="1" />

        {/* Cardinal Labels */}
        <text x={cx} y={cy - maxRadius - 21} textAnchor="middle" fontSize="11" fontWeight="700" fill="#141d1f" fontFamily="JetBrains Mono, monospace">
          N
        </text>
        <text x={cx + maxRadius + 24} y={cy + 4} textAnchor="middle" fontSize="11" fontWeight="600" fill="#5b6a6d" fontFamily="JetBrains Mono, monospace">
          E
        </text>
        <text x={cx} y={cy + maxRadius + 29} textAnchor="middle" fontSize="11" fontWeight="600" fill="#5b6a6d" fontFamily="JetBrains Mono, monospace">
          S
        </text>
        <text x={cx - maxRadius - 24} y={cy + 4} textAnchor="middle" fontSize="11" fontWeight="600" fill="#5b6a6d" fontFamily="JetBrains Mono, monospace">
          W
        </text>

        {/* Acquiring sweep ring */}
        {isAcquiring && (
          <circle
            cx={cx}
            cy={cy}
            r={maxRadius * 0.45}
            fill="none"
            stroke="#0f766e"
            strokeWidth="2"
            strokeOpacity="0.45"
          >
            <animate attributeName="r" values={`18;${maxRadius}`} dur="2.2s" repeatCount="indefinite" />
            <animate attributeName="stroke-opacity" values="0.65;0" dur="2.2s" repeatCount="indefinite" />
          </circle>
        )}

        {/* Drift polyline */}
        {trackPoints && recentTrack.length > 1 && (
          <polyline
            points={trackPoints}
            fill="none"
            stroke="#0f766e"
            strokeWidth="1.75"
            strokeOpacity="0.55"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* Accuracy radius circle */}
        {fix && (
          <circle
            cx={cx}
            cy={cy}
            r={Math.max(accCircleRadius, 12)}
            fill={fillColor}
            stroke={strokeColor}
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />
        )}

        {/* Heading indicator */}
        {fix && hasHeading && (
          <g transform={`rotate(${heading} ${cx} ${cy})`}>
            <polygon points={`${cx},${cy - 26} ${cx - 6},${cy - 10} ${cx + 6},${cy - 10}`} fill={strokeColor} />
          </g>
        )}

        {/* Center fix marker */}
        <circle cx={cx} cy={cy} r={fix ? 6 : 4} fill={strokeColor} stroke="#ffffff" strokeWidth="2.5" />

        {/* Range scale label */}
        <text
          x={cx + 6}
          y={cy - maxRadius + 14}
          fontSize="10"
          fill="#6c7b7e"
          fontFamily="JetBrains Mono, monospace"
        >
          ±{Math.round(scaleMeters)} m
        </text>
        <text
          x={cx + 6}
          y={cy - maxRadius * 0.66 + 14}
          fontSize="10"
          fill="#6c7b7e"
          fontFamily="JetBrains Mono, monospace"
        >
          ±{Math.round(scaleMeters * 0.66)} m
        </text>
      </svg>

      <div className="scope-caption">
        <span>{fix ? `Radius ±${fix.accuracy.toFixed(1)} m` : isAcquiring ? 'Scanning for GNSS fix…' : 'No active fix'}</span>
        <span>
          {hasHeading
            ? `Heading ${Math.round(heading)}° ${bearingToCardinal(heading)}`
            : 'Heading —'}
        </span>
        <span>Samples: {track.length}</span>
      </div>
    </div>
  );
}
