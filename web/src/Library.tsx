import { useState } from 'react';
import type { ProjectSummary } from './api';
import { Modal, Segmented } from './ui/controls';
import { Icon } from './ui/icons';

export function Library({
  entries,
  currentId,
  onClose,
  onOpen,
  onUseTemplate,
  onDuplicate,
  onDelete,
  onImportFile,
}: {
  entries: ProjectSummary[];
  currentId: string | null;
  onClose: () => void;
  onOpen: (id: string) => void;
  onUseTemplate: (id: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onImportFile: (file: File) => void;
}) {
  const [tab, setTab] = useState<'jigs' | 'templates'>('jigs');
  const [confirm, setConfirm] = useState<string | null>(null);
  const list = entries.filter((e) => (tab === 'templates' ? e.template : !e.template));
  return (
    <Modal title="Library" onClose={onClose} wide>
      <div className="lib-top">
        <Segmented
          label="Library"
          value={tab}
          options={[
            { id: 'jigs', label: `Saved jigs (${entries.filter((e) => !e.template).length})` },
            { id: 'templates', label: `Templates (${entries.filter((e) => e.template).length})` },
          ]}
          onChange={setTab}
        />
        <label className="btn sm">
          <Icon.Upload width={15} height={15} /> Import project file
          <input
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImportFile(f);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {list.length === 0 && (
        <p className="empty">{tab === 'templates' ? 'No templates yet. Use Save → Save as template to make one from the current jig.' : 'Nothing saved yet. Press Save to keep this jig on your server.'}</p>
      )}
      <ul className="library">
        {list.map((p, i) => (
          <li key={p.id} style={{ animationDelay: `${i * 30}ms` }} className={p.id === currentId ? 'current' : ''}>
            <span className="lib-icon">{p.template ? <Icon.Template /> : <Icon.Box />}</span>
            <span className="lib-name">
              <b>{p.name}</b>
              <small>{new Date(p.updatedAt).toLocaleString()}</small>
            </span>
            {p.template ? (
              <button type="button" className="btn primary sm" onClick={() => onUseTemplate(p.id)}>
                Use template
              </button>
            ) : (
              <button type="button" className="btn primary sm" onClick={() => onOpen(p.id)}>
                Open
              </button>
            )}
            {p.template && (
              <button type="button" className="btn sm" onClick={() => onOpen(p.id)} title="Edit the template itself">
                Edit
              </button>
            )}
            <button type="button" className="icon-btn" title="Duplicate" onClick={() => onDuplicate(p.id)}>
              <Icon.Copy />
            </button>
            {confirm === p.id ? (
              <button type="button" className="btn danger sm" onClick={() => onDelete(p.id)} onBlur={() => setConfirm(null)} autoFocus>
                Delete?
              </button>
            ) : (
              <button type="button" className="icon-btn" title="Delete" onClick={() => setConfirm(p.id)}>
                <Icon.Trash />
              </button>
            )}
          </li>
        ))}
      </ul>
    </Modal>
  );
}
