import React, { useState } from 'react';
import { FileText, Braces } from 'lucide-react';
import type { BountyPoolRealm } from '../engine/bountyPoolRealm';
import { MarkdownRenderer } from './MarkdownRenderer';

interface RenderExplorerProps {
  realm: BountyPoolRealm;
  selectedBountyId: number;
}

export const RenderExplorer: React.FC<RenderExplorerProps> = ({
  realm,
  selectedBountyId,
}) => {
  const [route, setRoute] = useState<string>(`bounty/${selectedBountyId}`);
  const [showRaw, setShowRaw] = useState<boolean>(false);

  const renderedMarkdown = realm.render(route);
  const bountyJson = (() => {
    try {
      return JSON.stringify(JSON.parse(realm.getBountyJSON(selectedBountyId)), null, 2);
    } catch (err) {
      return String(err);
    }
  })();
  const statsJson = JSON.stringify(JSON.parse(realm.getPoolStatsJSON()), null, 2);

  return (
    <div className="two-col-asymmetric">
      <div className="panel stack-md">
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="panel-title">gnoweb Render(path) explorer</h2>
            <p className="panel-subtitle">
              Deterministic markdown rendered identically to on-chain gnoweb output
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowRaw((v) => !v)}
          >
            <FileText size={14} strokeWidth={1.5} />
            {showRaw ? 'Rendered view' : 'Raw markdown'}
          </button>
        </div>

        <div className="row-wrap">
          <button
            type="button"
            className={`btn btn-sm ${route === '' ? 'btn-primary' : ''}`}
            onClick={() => setRoute('')}
          >
            : (Home)
          </button>
          <button
            type="button"
            className={`btn btn-sm ${route === `bounty/${selectedBountyId}` ? 'btn-primary' : ''}`}
            onClick={() => setRoute(`bounty/${selectedBountyId}`)}
          >
            :bounty/{selectedBountyId}
          </button>
          <button
            type="button"
            className={`btn btn-sm ${route === 'audit' ? 'btn-primary' : ''}`}
            onClick={() => setRoute('audit')}
          >
            :audit
          </button>
          <button
            type="button"
            className={`btn btn-sm ${route === 'safety' ? 'btn-primary' : ''}`}
            onClick={() => setRoute('safety')}
          >
            :safety
          </button>
        </div>

        <div className="row-wrap">
          <input
            aria-label="gnoweb render path"
            className="input mono"
            style={{ flex: 1 }}
            value={route}
            onChange={(e) => setRoute(e.target.value)}
            placeholder="bounty/1 or audit or safety"
          />
        </div>

        {showRaw ? (
          <pre className="code-block">{renderedMarkdown}</pre>
        ) : (
          <MarkdownRenderer
            markdown={renderedMarkdown}
            onNavigate={(nextPath) => setRoute(nextPath)}
          />
        )}
      </div>

      <div className="panel stack-md">
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="panel-title">vm/qeval JSON endpoints</h2>
            <p className="panel-subtitle">
              GetBountyJSON({selectedBountyId}) and GetPoolStatsJSON()
            </p>
          </div>
          <Braces size={16} strokeWidth={1.5} color="var(--text-muted)" />
        </div>

        <div className="stack-sm">
          <span className="field-label mono">GetPoolStatsJSON()</span>
          <pre className="code-block">{statsJson}</pre>
        </div>

        <div className="stack-sm">
          <span className="field-label mono">GetBountyJSON({selectedBountyId})</span>
          <pre className="code-block" style={{ maxHeight: 420, overflowY: 'auto' }}>
            {bountyJson}
          </pre>
        </div>
      </div>
    </div>
  );
};
