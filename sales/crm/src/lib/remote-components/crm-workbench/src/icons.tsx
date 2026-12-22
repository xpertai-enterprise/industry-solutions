import {
  Add01Icon,
  ArrowDown01Icon,
  BanknoteIcon,
  Building02Icon,
  Calendar03Icon,
  Cancel01Icon,
  FileTextIcon,
  HashIcon,
  Home01Icon,
  LayoutGridIcon,
  LinkIcon,
  ListIcon,
  Mail01Icon,
  MessageSquareIcon,
  MessageSquarePlusIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PhoneIcon,
  RefreshCwIcon,
  SaveIcon,
  Search01Icon,
  SquareIcon,
  Table01Icon,
  Target01Icon,
  Tick02Icon,
  UserRoundIcon,
  WorkflowIcon
} from "@hugeicons/core-free-icons";
import { Icon as SharedIcon, type IconSvgElement } from "@xpert-ai/shadcn-ui";
declare const React: typeof import("react");

const icons = new Map<string, IconSvgElement>([
  ["home", Home01Icon],
  ["message", MessageSquareIcon],
  ["message-plus", MessageSquarePlusIcon],
  ["building", Building02Icon],
  ["person", UserRoundIcon],
  ["target", Target01Icon],
  ["check", Tick02Icon],
  ["note", FileTextIcon],
  ["grid", LayoutGridIcon],
  ["workflow", WorkflowIcon],
  ["search", Search01Icon],
  ["list", ListIcon],
  ["plus", Add01Icon],
  ["refresh", RefreshCwIcon],
  ["more", MoreHorizontalIcon],
  ["chevron", ArrowDown01Icon],
  ["close", Cancel01Icon],
  ["save", SaveIcon],
  ["edit", PencilIcon],
  ["table", Table01Icon],
  ["link", LinkIcon],
  ["mail", Mail01Icon],
  ["phone", PhoneIcon],
  ["calendar", Calendar03Icon],
  ["money", BanknoteIcon],
  ["hash", HashIcon],
]);

export function Icon({ name }: { name: string }) {
  const glyph = icons.get(name) ?? SquareIcon;
  return (
    <SharedIcon icon={glyph}
      className="crm20-icon"
      size={16}
      aria-hidden="true"
      focusable="false"
    />
  );
}
