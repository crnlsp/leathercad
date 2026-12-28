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

import { DeleteFooter } from './DeleteFooter.js';
import { NumberField } from './NumberField.js';
import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import type { IconName } from './icons/names.js';
import { Tile, Tiles } from './Tiles.js';
import { HelpTip } from './Tooltip.js';

/** The guide there is, whole, and the one it adds, on its side of it. */
const SIDE_ICON: Readonly<Record<GuideSide, IconName>> = {
  above: 'guide-above',
  below: 'guide-below',
  left: 'guide-left',
  right: 'guide-right',
};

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
    <>
      <section className="panel-group" data-testid="guides-panel">
        <h3 className="panel-heading">
          {t('guides.title')}
          <HelpTip text={t('guides.help')} />
        </h3>
        <Tiles>
          <Tile
            testId="guide-add-horizontal"
            icon={<Icon of="guide-level" size={18} />}
            onClick={() => add(0)}
          >
            {t('guides.horizontal')}
          </Tile>
          <Tile
            testId="guide-add-vertical"
            icon={<Icon of="guide-upright" size={18} />}
            onClick={() => add(Math.PI / 2)}
          >
            {t('guides.vertical')}
          </Tile>
        </Tiles>
        {guides.length > 0 && (
          <div className="cells guide-list">
            {guides.map((guide, index) => (
              <button
                type="button"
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
            <div className="cells">
              {/* Only what places it: a level guide's x would move nothing (X8).
                  Named as Position names them. */}
              {guidePlaceAxes(picked).map((axis) => (
                <NumberField
                  key={axis}
                  label={t(axis === 'x' ? 'arrange.left' : 'arrange.bottom')}
                  value={picked.origin[axis]}
                  onCommit={(value) =>
                    store.dispatch(
                      setGuide({ ...picked, origin: { ...picked.origin, [axis]: value } }),
                    )
                  }
                />
              ))}
              <NumberField
                label={t('editor.tooth.angle')}
                value={(picked.angleRad * 180) / Math.PI}
                suffix="°"
                step={15}
                onCommit={(degrees) =>
                  store.dispatch(setGuide({ ...picked, angleRad: (degrees * Math.PI) / 180 }))
                }
              />
            </div>
            <h4 className="panel-heading">{t('guides.parallel.title')}</h4>
            <div className="cells">
              <NumberField
                label={t('guides.parallel.distance')}
                value={distance}
                min={0}
                onCommit={setDistance}
              />
            </div>
            <Tiles>
              {guideSides(picked).map((side) => (
                <Tile
                  key={side}
                  testId={`guide-parallel-${side}`}
                  icon={<Icon of={SIDE_ICON[side]} size={18} />}
                  onClick={() => addParallel(side)}
                >
                  {t(`guides.parallel.${side}`)}
                </Tile>
              ))}
            </Tiles>
          </div>
        )}
      </section>
      {picked !== undefined && (
        <DeleteFooter
          testId="guide-delete"
          reason={null}
          onClick={() => store.dispatch(deleteGuide(picked.id))}
        >
          {t('guides.delete')}
        </DeleteFooter>
      )}
    </>
  );
}
