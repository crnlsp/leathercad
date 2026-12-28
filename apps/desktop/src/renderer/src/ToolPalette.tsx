import { useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';

import { useI18n } from './i18n.js';
import { KeyCap, useKeysInSentences } from './keyCaps.js';
import { pressOf } from './PanelFold.js';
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
 * It folds from its title row, as Parts beside it does; collapsed, the toggle
 * alone leads the column, as on a panel's strip. In focus mode (U.5) it stays
 * collapsed, and has no toggle of its own.
 * The Sheets view has no rail: no tool acts on paper (U.33).
 */
export function ToolPalette({
  activeId,
  onSelect,
  collapsed,
  onToggleCollapsed,
}: {
  activeId: string;
  onSelect: (id: string) => void;
  collapsed: boolean;
  /** Absent in focus mode, where the rail shows keys only. */
  onToggleCollapsed?: (() => void) | undefined;
}) {
  const { t } = useI18n();
  const keys = useKeysInSentences();
  const toggle = collapsed ? t('tools.showNames') : t('tools.hideNames');
  const [tight, rail] = useRailFit(collapsed, onToggleCollapsed !== undefined);
  return (
    <nav
      ref={rail}
      className={['rail', collapsed ? 'collapsed' : '', tight ? 'tight' : '']
        .filter((name) => name !== '')
        .join(' ')}
      data-testid="tool-rail"
      aria-label={t('tools.label')}
    >
      {onToggleCollapsed !== undefined && (
        <header className="panel-title rail-title">
          {!collapsed && <h2>{t('tools.label')}</h2>}
          <Tooltip text={toggle}>
            <button
              type="button"
              className="icon-toggle panel-toggle"
              data-testid="rail-toggle"
              aria-label={toggle}
              onClick={(event) => {
                pressOf(event);
                onToggleCollapsed();
              }}
            >
              <Icon of="panel-left" />
            </button>
          </Tooltip>
        </header>
      )}

      {TOOL_GROUPS.filter((group) => group.tools.length > 0).map((group) => (
        <div className="rail-group" key={group.id ?? 'lead'}>
          {group.id !== null &&
            (collapsed ? (
              <hr className="rail-rule" aria-label={t(`tools.group.${group.id}`)} />
            ) : (
              <h3 className="rail-heading">{t(`tools.group.${group.id}`)}</h3>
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
                  aria-pressed={tool.id === activeId}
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
  collapsed: boolean,
  titled: boolean,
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
    // The names change how tall the groups are, and focus mode takes the title.
  }, [rail, collapsed, titled]);

  return [tight, setRail];
}
