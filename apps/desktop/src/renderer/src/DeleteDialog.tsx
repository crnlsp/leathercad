import type {
  DeletePlan,
  DeleteResolution,
  PlannedAllowance,
  PlannedDependent,
} from '@leathercad/document';
import { isHolesAlongALine } from '@leathercad/domain';

import type { Translate } from '../../shared/i18n.js';
import { Dialog } from './Dialog.js';
import { useI18n } from './i18n.js';
import { Tooltip } from './Tooltip.js';

/**
 * Asks what to do with the features that follow what is being deleted.
 *
 * ADR 0009: a delete never changes a feature the user did not name without
 * showing them first. Everything here is read from `planDelete` — the same plan
 * the command enforces — so the dialog cannot describe a different delete from
 * the one that happens.
 *
 * **No destructive default.** Focus starts on Cancel, and Escape cancels, as in
 * every dialog that destroys (U.27).
 */
export function DeleteDialog({
  what,
  plan,
  onResolve,
  onCancel,
}: {
  what: string;
  plan: DeletePlan;
  onResolve: (resolution: DeleteResolution) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const following = [
    // An outline losing its fold's allowance (9.1b) or its fit (9.1c) is never deleted itself.
    ...plan.allowances.map((outline) => ({ ...outline, note: noteForAllowance(outline, t) })),
    ...plan.dependents.map((dependent) => ({ ...dependent, note: noteFor(dependent, t) })),
  ];
  const freezable = following.filter((each) => each.freezable).length;
  const takesMore = plan.dependents.length + plan.seams.length > 0;

  return (
    <Dialog
      title={t('deleteDialog.title', { what })}
      kind="destroys"
      message
      testId="delete-dialog"
      onClose={onCancel}
      cancel={{ testId: 'delete-cancel' }}
      secondary={
        <Tooltip text={t('deleteDialog.freezeTooltip')}>
          <button
            type="button"
            className="tool"
            data-testid="delete-freeze"
            disabled={freezable === 0}
            onClick={() => onResolve('freeze-dependents')}
          >
            {t('deleteDialog.freeze', { count: freezable })}
          </button>
        </Tooltip>
      }
      main={{
        label: t(takesMore ? 'deleteDialog.deleteAll' : 'deleteDialog.deleteOnly'),
        danger: true,
        testId: 'delete-all',
        onClick: () => onResolve('delete-dependents'),
      }}
    >
      <p>{t('deleteDialog.follow')}</p>

      {groupByPart(following).map((group) => (
        <section className="dialog-group" key={group.partId}>
          <div className="dialog-part">{group.partName}</div>
          <ul>
            {group.following.map((each) => (
              <li key={each.featureId}>
                <b>{each.name}</b> <span className="dialog-note">{each.note}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {plan.seams.length > 0 && (
        <section className="dialog-group">
          <div className="dialog-part">{t('deleteDialog.seams')}</div>
          <ul>
            {alikeSeams(plan.seams, t).map(({ words, stays, times }) => (
              <li key={`${words} ${String(stays)}`}>
                <b>{times === 1 ? words : t('deleteDialog.seamTimes', { seam: words, times })}</b>{' '}
                <span className="dialog-note">
                  {t(stays ? 'deleteDialog.note.seamIfKept' : 'deleteDialog.note.seamGone')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Dialog>
  );
}

/** What happens to one dependent under each choice, in a few words. */
function noteFor(dependent: PlannedDependent, t: Translate): string {
  if (dependent.freezable) return t('deleteDialog.note.freezable');
  if (dependent.staysIfKept) return t('deleteDialog.note.indirect');
  if (dependent.direct && isHolesAlongALine(dependent.kind)) return t('deleteDialog.note.holes');
  if (dependent.direct) return t('deleteDialog.note.direct');
  return t('deleteDialog.note.withSource');
}

/** The seams as the maker can tell them apart: two pieces sewn in three places read as one, ×3. */
function alikeSeams(
  seams: DeletePlan['seams'],
  t: Translate,
): { words: string; stays: boolean; times: number }[] {
  const lines: { words: string; stays: boolean; times: number }[] = [];
  for (const seam of seams) {
    const words = t('deleteDialog.seam', {
      a: seam.aPartName ?? t('deleteDialog.missingSide'),
      b: seam.bPartName ?? t('deleteDialog.missingSide'),
    });
    const stays = seam.staysIfKept;
    const line = lines.find((each) => each.words === words && each.stays === stays);
    if (line === undefined) lines.push({ words, stays, times: 1 });
    else line.times += 1;
  }
  return lines;
}

/** What happens to an outline whose fold's allowance goes with the fold, or a gusset's fit with its seam. */
function noteForAllowance(outline: PlannedAllowance, t: Translate): string {
  if (outline.from === 'seam') {
    return t(outline.freezable ? 'deleteDialog.note.fitIfKept' : 'deleteDialog.note.fit');
  }
  return t(outline.freezable ? 'deleteDialog.note.allowanceIfKept' : 'deleteDialog.note.allowance');
}

type Following = Pick<PlannedDependent, 'featureId' | 'name' | 'partId' | 'partName'> & {
  readonly note: string;
};

function groupByPart(
  all: readonly Following[],
): { partId: string; partName: string; following: Following[] }[] {
  const groups: { partId: string; partName: string; following: Following[] }[] = [];
  for (const each of all) {
    let group = groups.find((g) => g.partId === each.partId);
    if (group === undefined) {
      group = { partId: each.partId, partName: each.partName, following: [] };
      groups.push(group);
    }
    group.following.push(each);
  }
  return groups;
}
