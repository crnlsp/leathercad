import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import { Tile } from './Tiles.js';

/**
 * *Sew together…*, wherever the selection can be sewn: it opens the seam's
 * fields. With one side picked, what it asks for is the other: *Sew to…*.
 */
export function SewTile({ onSew, both = false }: { onSew: () => void; both?: boolean }) {
  const { t } = useI18n();
  return (
    <Tile testId="sew-together" icon={<Icon of="spool" size={18} />} onClick={onSew}>
      {t(both ? 'seams.make' : 'seams.sewTo')}
    </Tile>
  );
}
