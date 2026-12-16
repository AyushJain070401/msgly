/**
 * The architecture stack drawn as a flow. Brackets above the boxes say who
 * owns each part; the two arrows between every pair say what moves (send()
 * out, webhooks back). The layer list below says what the pieces are.
 */
const NODE_W = 150;
const GAP = 44;
const PAD_X = 2;
const BRACKET_Y = 18;
const BOX_Y = 44;
const BOX_H = 64;
const OUT_Y = BOX_Y + BOX_H / 2 - 7;
const IN_Y = BOX_Y + BOX_H / 2 + 7;
const LEGEND_Y = BOX_Y + BOX_H + 34;

const NODES = [
  { label: 'Your app', sub: 'Express, worker, …', own: 'you' },
  { label: '@msgly/core', sub: 'hub, retries, limits', own: 'msgly' },
  { label: 'Adapter', sub: 'one package per channel', own: 'msgly' },
  { label: 'Platform API', sub: 'Meta, Twilio, Google, …', own: 'platform' },
  { label: 'Customer', sub: 'phone, inbox, app', own: 'platform' },
].map((n, i) => ({ ...n, x: PAD_X + i * (NODE_W + GAP) }));

const W = PAD_X * 2 + NODES.length * NODE_W + (NODES.length - 1) * GAP;
const H = LEGEND_Y + 10;

const GROUPS = [
  { label: 'Your code', from: 0, to: 0 },
  { label: 'msgly', from: 1, to: 2 },
  { label: 'Platform', from: 3, to: 4 },
];

function Arrow({ x1, x2, y, dir }: { x1: number; x2: number; y: number; dir: 'right' | 'left' }) {
  const tip = dir === 'right' ? x2 : x1;
  const back = dir === 'right' ? -6 : 6;
  return (
    <g>
      <line className="flow-lane" x1={x1} y1={y} x2={x2} y2={y} />
      <path className="flow-tip" d={`M${tip + back} ${y - 4} L${tip} ${y} L${tip + back} ${y + 4}`} />
    </g>
  );
}

export default function FlowDiagram() {
  return (
    <div className="flow-scroll">
      <svg
        className="flow-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="A message leaves your app, passes through msgly core and a channel adapter to the platform API and on to the customer. Replies travel back along the same path and arrive as webhooks."
      >
        {GROUPS.map((g) => {
          const x1 = NODES[g.from]!.x;
          const x2 = NODES[g.to]!.x + NODE_W;
          return (
            <g key={g.label} className="flow-group" data-own={NODES[g.from]!.own}>
              <path d={`M${x1} ${BRACKET_Y + 8} V${BRACKET_Y + 2} H${x2} V${BRACKET_Y + 8}`} />
              <text x={(x1 + x2) / 2} y={BRACKET_Y - 4}>
                {g.label}
              </text>
            </g>
          );
        })}

        {NODES.slice(0, -1).map((n, i) => {
          const x1 = n.x + NODE_W + 6;
          const x2 = NODES[i + 1]!.x - 6;
          return (
            <g key={`lane-${i}`}>
              <Arrow x1={x1} x2={x2} y={OUT_Y} dir="right" />
              <Arrow x1={x1} x2={x2} y={IN_Y} dir="left" />
            </g>
          );
        })}

        {NODES.map((n) => (
          <g key={n.label} className="flow-node" data-own={n.own}>
            <rect x={n.x} y={BOX_Y} width={NODE_W} height={BOX_H} rx="6" />
            <text className="flow-title" x={n.x + NODE_W / 2} y={BOX_Y + 28}>
              {n.label}
            </text>
            <text className="flow-sub" x={n.x + NODE_W / 2} y={BOX_Y + 46}>
              {n.sub}
            </text>
          </g>
        ))}

        <g className="flow-legend">
          <Arrow x1={W / 2 - 170} x2={W / 2 - 146} y={LEGEND_Y - 4} dir="right" />
          <text x={W / 2 - 138} y={LEGEND_Y}>
            send() · outbound
          </text>
          <Arrow x1={W / 2 + 14} x2={W / 2 + 38} y={LEGEND_Y - 4} dir="left" />
          <text x={W / 2 + 46} y={LEGEND_Y}>
            handleWebhook() · inbound
          </text>
        </g>
      </svg>
    </div>
  );
}
