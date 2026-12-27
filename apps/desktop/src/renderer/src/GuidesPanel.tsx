import { useState } from 'react';
import { formatNumber } from '@leathercad/core';
import { addGuide, deleteGuide, setGuide, type DocumentStore } from '@leathercad/document';
import {
  guidePlaceAxes,
  guideSides,
  parallelGuide,
  type GuideSide,
  type Project,
} from '@leathercad/domain';

import { NumberField } from './NumberField.js';
import { useI18n } from './i18n.js';
import { HelpTip } from './Tooltip.js';

export function GuidesPanel({
  store,
  project,
  nextId,
}: {
  store: DocumentStore;
  project: Project;
  nextId: () => string;
}) {
  const { t } = useI18n();
  const selected = store.getState().selection.guide;
  const guides = project.guides ?? [];
  const picked = guides.find((guide) => guide.id === selected);
  // How far a parallel guide goes: the maker's last answer, not the document's.
  const [distance, setDistance] = useState(10);
  const add = (angleRad: number) => {
    const id = nextId();
    store.dispatch(addGuide({ id, origin: { x: 0, y: 0 }, angleRad }));
    store.selectGuide(id);
  };
  const addParallel = (side: GuideSide) => {
    if (picked === undefined) return;
    const moved = parallelGuide(picked, side, distance);
    if (moved === null) return;
    const id = nextId();
    store.dispatch(addGuide({ id, origin: moved.origin, angleRad: moved.angleRad }));
    store.selectGuide(id);
  };
  return (
    <section className="panel-group" data-testid="guides-panel">
      <h3 className="panel-heading">
        {t('guides.title')}
        <HelpTip text={t('guides.help')} />
      </h3>
      <div className="toolbar">
        <button className="tool" data-testid="guide-add-horizontal" onClick={() => add(0)}>
          {t('guides.horizontal')}
        </button>
        <button className="tool" data-testid="guide-add-vertical" onClick={() => add(Math.PI / 2)}>
          {t('guides.vertical')}
        </button>
      </div>
      {guides.length > 0 && (
        <div className="guide-list">
          {guides.map((guide, index) => (
            <button
              className="tool"
              key={guide.id}
              data-testid={`guide-${guide.id}`}
              aria-pressed={guide.id === selected}
              onClick={() => store.selectGuide(guide.id)}
            >
              {t('guides.item', { number: formatNumber(index + 1, 0) })}
            </button>
          ))}
        </div>
      )}
      {picked !== undefined && (
        <div className="guide-editor" data-testid="guide-editor">
          {/* Only what places it: a level guide's x would move nothing (X8). */}
          {guidePlaceAxes(picked).map((axis) => (
            <NumberField
              key={axis}
              label={t(`guides.${axis}`)}
              value={picked.origin[axis]}
              onCommit={(value) =>
                store.dispatch(setGuide({ ...picked, origin: { ...picked.origin, [axis]: value } }))
              }
            />
          ))}
          <NumberField
            label={t('guides.angle')}
            value={(picked.angleRad * 180) / Math.PI}
            suffix="°"
            step={15}
            onCommit={(degrees) =>
              store.dispatch(setGuide({ ...picked, angleRad: (degrees * Math.PI) / 180 }))
            }
          />
          <div className="guide-parallel" role="group" aria-label={t('guides.parallel.title')}>
            <NumberField
              label={t('guides.parallel.distance')}
              value={distance}
              min={0}
              onCommit={setDistance}
            />
            <div className="toolbar">
              {guideSides(picked).map((side) => (
                <button
                  key={side}
                  className="tool"
                  data-testid={`guide-parallel-${side}`}
                  onClick={() => addParallel(side)}
                >
                  {t(`guides.parallel.${side}`)}
                </button>
              ))}
            </div>
          </div>
          <button
            className="tool danger"
            data-testid="guide-delete"
            onClick={() => store.dispatch(deleteGuide(picked.id))}
          >
            {t('guides.delete')}
          </button>
        </div>
      )}
    </section>
  );
}
