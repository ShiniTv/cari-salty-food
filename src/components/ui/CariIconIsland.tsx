/** Static morphicons island for Astro layouts (search, bag, etc.). */
import { CariIcon, type CariIconName } from "./CariIcon";

export default function CariIconIsland({
  name,
  size = 17,
  className,
}: {
  name: CariIconName;
  size?: number;
  className?: string;
}) {
  return <CariIcon name={name} size={size} className={className} />;
}
