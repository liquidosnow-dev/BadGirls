import { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import type { UnlockedClueEvent } from '../domain/storyEngine';

interface ClueTimelineVizProps {
  events: UnlockedClueEvent[];
  selectedClueId: string | null;
  onSelectClue: (clueId: string) => void;
}

function formatClockTime(epochMs: number): string {
  const date = new Date(epochMs);
  return date.toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatElapsedDelta(firstMs: number, currentMs: number): string {
  const deltaSec = Math.max(0, Math.round((currentMs - firstMs) / 1000));
  if (deltaSec === 0) return 'T+0s';
  if (deltaSec < 60) return `T+${deltaSec}s`;
  const mins = Math.floor(deltaSec / 60);
  const secs = deltaSec % 60;
  return `T+${mins}m ${secs}s`;
}

function categoryColor(category: UnlockedClueEvent['clue']['category']): string {
  switch (category) {
    case 'Cryptographic':
      return '#2563eb';
    case 'Testimonial':
      return '#d97706';
    case 'Physical':
    default:
      return '#0f172a';
  }
}

function truncateLabel(text: string, maxLen = 18): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

export function ClueTimelineViz({
  events,
  selectedClueId,
  onSelectClue,
}: ClueTimelineVizProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [width, setWidth] = useState(640);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      if (el.clientWidth > 0) {
        setWidth(el.clientWidth);
      }
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const activeEvent =
    events.find((e) => e.clue.id === selectedClueId) ??
    events[events.length - 1] ??
    null;

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    if (events.length === 0) return;

    const height = 164;
    const isNarrow = width < 460;
    const padLeft = isNarrow ? 56 : Math.min(84, Math.max(60, width * 0.13));
    const padRight = isNarrow ? 56 : Math.min(84, Math.max(60, width * 0.13));
    const baselineY = 92;

    svg
      .attr('viewBox', `0 0 ${width} ${height}`)
      .attr('width', width)
      .attr('height', height);

    const xScale = d3
      .scaleLinear()
      .domain([0, Math.max(1, events.length - 1)])
      .range([padLeft, Math.max(padLeft + 1, width - padRight)]);

    const points = events.map((ev, index) => {
      const x = events.length === 1 ? width / 2 : xScale(index);
      const y =
        events.length === 1
          ? baselineY - 12
          : baselineY + (index % 2 === 0 ? -18 : 16);
      return { ev, x, y };
    });

    // Horizontal baseline axis
    svg
      .append('line')
      .attr('x1', 16)
      .attr('x2', width - 16)
      .attr('y1', baselineY)
      .attr('y2', baselineY)
      .attr('stroke', '#e2e8f0')
      .attr('stroke-width', 1.5);

    // Subtle vertical tick stems down to baseline
    svg
      .selectAll('line.stem')
      .data(points)
      .join('line')
      .attr('class', 'stem')
      .attr('x1', (d) => d.x)
      .attr('x2', (d) => d.x)
      .attr('y1', (d) => d.y)
      .attr('y2', baselineY)
      .attr('stroke', '#cbd5e1')
      .attr('stroke-dasharray', '2,2')
      .attr('stroke-width', 1);

    // Curved chronological discovery path using D3 line generator
    if (points.length > 1) {
      const pathGen = d3
        .line<(typeof points)[number]>()
        .x((d) => d.x)
        .y((d) => d.y)
        .curve(d3.curveMonotoneX);

      svg
        .append('path')
        .datum(points)
        .attr('d', pathGen)
        .attr('fill', 'none')
        .attr('stroke', '#2563eb')
        .attr('stroke-width', 2.25)
        .attr('stroke-linecap', 'round');
    }

    const firstUnlockMs = events[0].unlockedAt;

    const nodes = svg
      .selectAll('g.timeline-node')
      .data(points)
      .join('g')
      .attr('class', 'timeline-node')
      .attr('transform', (d) => `translate(${d.x}, ${d.y})`)
      .style('cursor', 'pointer')
      .attr('role', 'button')
      .attr('tabindex', 0)
      .attr('aria-label', (d) => `#${d.ev.order} ${d.ev.clue.title} unlocked at ${formatClockTime(d.ev.unlockedAt)}`)
      .on('click', (_event, d) => onSelectClue(d.ev.clue.id))
      .on('keydown', (event: KeyboardEvent, d) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelectClue(d.ev.clue.id);
        }
      });

    // Selection halo
    nodes
      .append('circle')
      .attr('r', 15)
      .attr('fill', 'none')
      .attr('stroke', (d) =>
        activeEvent?.clue.id === d.ev.clue.id ? '#2563eb' : 'transparent',
      )
      .attr('stroke-width', 2)
      .attr('stroke-opacity', 0.35);

    // Main node circle
    nodes
      .append('circle')
      .attr('r', 10)
      .attr('fill', (d) => categoryColor(d.ev.clue.category))
      .attr('stroke', '#ffffff')
      .attr('stroke-width', 2.5);

    // Order number inside circle
    nodes
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '0.34em')
      .attr('fill', '#ffffff')
      .attr('font-size', '10px')
      .attr('font-weight', '700')
      .attr('font-family', 'JetBrains Mono, monospace')
      .text((d) => `${d.ev.order}`);

    // Clue title above/below node depending on stagger
    nodes
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('y', (_d, idx) => (events.length === 1 || idx % 2 === 0 ? -22 : 28))
      .attr('fill', (d) =>
        activeEvent?.clue.id === d.ev.clue.id ? '#0f172a' : '#475569',
      )
      .attr('font-size', '11px')
      .attr('font-weight', (d) =>
        activeEvent?.clue.id === d.ev.clue.id ? '700' : '600',
      )
      .attr('font-family', 'DM Sans, sans-serif')
      .text((d) => truncateLabel(d.ev.clue.title, isNarrow ? 13 : 18));

    // Elapsed & unlock timestamp along bottom axis
    svg
      .selectAll('text.axis-time')
      .data(points)
      .join('text')
      .attr('class', 'axis-time')
      .attr('x', (d) => d.x)
      .attr('y', height - 10)
      .attr('text-anchor', 'middle')
      .attr('fill', '#64748b')
      .attr('font-size', '10px')
      .attr('font-family', 'JetBrains Mono, monospace')
      .text((d) =>
        isNarrow
          ? formatClockTime(d.ev.unlockedAt)
          : `${formatClockTime(d.ev.unlockedAt)} · ${formatElapsedDelta(firstUnlockMs, d.ev.unlockedAt)}`,
      );
  }, [events, width, activeEvent?.clue.id, onSelectClue]);

  return (
    <section
      aria-label="Chronological Clue Discovery Path"
      className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-display text-xs font-semibold text-slate-900">
            Chronological Discovery Path
          </h4>
          <p className="text-xs text-slate-500">
            D3 sequence mapping unlock order, elapsed delta, and originating narrative node
          </p>
        </div>
        <div className="text-xs text-slate-500 tabular-nums">
          <span className="font-medium text-slate-900">Physical</span>
          <span aria-hidden="true"> · </span>
          <span className="font-medium text-blue-700">Cryptographic</span>
          <span aria-hidden="true"> · </span>
          <span className="font-medium text-amber-700">Testimonial</span>
        </div>
      </div>

      {events.length === 0 ? (
        <div className="h-28 flex items-center justify-center rounded-md border border-dashed border-slate-300 bg-white px-4 text-center">
          <p className="text-xs text-slate-500 max-w-sm">
            No clues unlocked yet. Inspect archive logs or interrogate suspects in ChatScreen to record your discovery timeline.
          </p>
        </div>
      ) : (
        <>
          <div ref={containerRef} className="w-full bg-white border border-slate-200 rounded-md overflow-hidden">
            <svg
              ref={svgRef}
              data-testid="clue-discovery-timeline-svg"
              className="w-full block select-none"
            />
          </div>

          {activeEvent && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-600 tabular-nums">
              <div>
                <span className="font-mono font-semibold text-slate-900">
                  #{activeEvent.order}
                </span>{' '}
                <span className="font-semibold text-slate-900">{activeEvent.clue.title}</span>
                <span aria-hidden="true"> · </span>
                <span>{activeEvent.sourceSpeaker}</span>
                <span aria-hidden="true"> · </span>
                <span className="font-mono">{activeEvent.sourceNodeId}</span>
              </div>
              <div className="font-mono text-slate-500">
                Unlocked {formatClockTime(activeEvent.unlockedAt)} ({formatElapsedDelta(events[0].unlockedAt, activeEvent.unlockedAt)})
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
