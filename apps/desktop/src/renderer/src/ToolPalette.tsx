import { useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';

import { useI18n } from './i18n.js';
import { KeyCap, useKeysInSentences } from './keyCaps.js';
import { TOOL_GROUPS } from './tools.js';
import { Tooltip } from './Tooltip.js';
import { Icon } from './icons/Icon.js';
import { ToolIcon } from './icons/ToolIcon.js';

/**
 * The mode palette — a column of its own.
 *
 * Modes only. Everything here changes what a click does and stays active until
 * another is chosen; nothing here fires and finishes. See
 * docs/superpowers/specs/2026-09-04-tool-palette-design.md.
 *
 * It used to sit above the parts tree and compete with it for height, which is
 * how the tree could shrink to nothing (audit §3.3). In its own column it never
 * scrolls and never competes (UI Foundations §7.1). **Expanded**, 152 px: label
 * and shortcut; a label too long for one line, as several translations are,
 * wraps, and its shortcut follows it (R17). **Collapsed**, 56 px: the icon,
 * with its key as a corner badge and the name and the guidance in the tooltip.
 * In focus mode (U.5) it stays collapsed, and has no toggle of its own.
 */
export function ToolPalette({
  activeId,
  onSelect,
  collapsed,
  onToggleCollapsed,
  view = 'design',
}: {
  activeId: string;
  onSelect: (id: string) => void;
  collapsed: boolean;
  /** Absent in focus mode, where the rail shows keys only. */
  onToggleCollapsed?: (() => void) | undefined;
  /** On the Sheets view no tool acts but Select, and the rail says where the others are (U.9). */
  view?: 'design' | 'sheets';
}) {
  const { t } = useI18n();
  const keys = useKeysInSentences();
  const toggle = collapsed ? t('tools.showNames') : t('tools.hideNames');
  const [tight, rail] = useRailFit(view, collapsed);
  return (
    <nav
      ref={rail}
      className={['rail', collapsed ? 'collapsed' : '', tight ? 'tight' : '']
        .filter((name) => name !== '')
        .join(' ')}
      data-testid="tool-rail"
      aria-label={t('tools.label')}
    >
      {TOOL_GROUPS.filter(
        (group) => group.tools.length > 0 && (view === 'design' || group.id === null),
      ).map((group) => (
        <div className="rail-group" key={group.id ?? 'lead'}>
          {group.id !== null &&
            (collapsed ? (
              <hr className="rail-rule" aria-label={t(`tools.group.${group.id}`)} />
            ) : (
              <h2 className="rail-heading">{t(`tools.group.${group.id}`)}</h2>
            ))}
          {group.tools.map((tool) => {
            const name = t(`tools.${tool.id}.name`);
            const howTo = t(`tools.${tool.id}.howTo`, keys);
            return (
              <Tooltip
                key={tool.id}
                text={collapsed ? t('tools.collapsedTooltip', { name, howTo }) : howTo}
                keys={`tool.${tool.id}`}
              >
                <button
                  type="button"
                  className={tool.id === activeId ? 'tool active' : 'tool'}
                  data-testid={`tool-${tool.id}`}
                  aria-label={collapsed ? name : undefined}
                  onClick={() => onSelect(tool.id)}
                >
                  {/* Icon and label and shortcut expanded, the shortcut after
                      the name's last line; the icon with the shortcut as a
                      corner badge collapsed (decisions §4.3). */}
                  <span className="tool-face">
                    <ToolIcon toolId={tool.id} size={collapsed ? 20 : 16} />
                    {!collapsed && (
                      <span className="tool-name">
                        {name}
                        <KeyCap command={`tool.${tool.id}`} />
                      </span>
                    )}
                  </span>
                  {collapsed && <KeyCap command={`tool.${tool.id}`} />}
                </button>
              </Tooltip>
            );
          })}
        </div>
      ))}

      {view === 'sheets' && !collapsed && (
        <p className="rail-note" data-testid="rail-note">
          {t('sheetsView.drawingTools', keys)}
        </p>
      )}

      {onToggleCollapsed !== undefined && (
        <Tooltip text={toggle}>
          <button
            type="button"
            className="tool rail-toggle"
            data-testid="rail-toggle"
            aria-pressed={!collapsed}
            aria-label={toggle}
            onClick={onToggleCollapsed}
          >
            <Icon of={collapsed ? 'chevrons-right' : 'chevrons-left'} />
          </button>
        </Tooltip>
      )}
    </nav>
  );
}

/**
 * Whether the rail takes its tight layout — less space around its groups, an
 * expanded rail's headings drawn as rules and its tools 24 px — because its
 * own does not fit the rail's height. Measured, not set at a window height:
 * what the rail needs depends on the language, a long name taking two lines
 * (R17); a 650 px threshold fitted only English, and not even that from 651
 * to 671 px. Read with the tight layout off, and applied in the frame the
 * size changed in, before it is painted.
 */
function useRailFit(
  view: 'design' | 'sheets',
  collapsed: boolean,
): readonly [boolean, (rail: HTMLElement | null) => void] {
  const [tight, setTight] = useState(false);
  const [rail, setRail] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (rail === null) return;
    const measure = (): void => {
      const shown = rail.classList.contains('tight');
      rail.classList.remove('tight');
      const overflows = rail.scrollHeight > rail.clientHeight;
      rail.classList.toggle('tight', shown);
      setTight(overflows);
    };
    measure();
    const observer = new ResizeObserver(() => flushSync(measure));
    // The rail as the window changes; its groups as their words do.
    for (const element of [rail, ...rail.children]) observer.observe(element);
    return () => observer.disconnect();
    // The view and the names change which groups there are.
  }, [rail, view, collapsed]);

  return [tight, setRail];
}
