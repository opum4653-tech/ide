/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { Button } from "../components/Button";
export { RefreshButton } from "../components/RefreshButton";
export type { RefreshButtonProps, RefreshButtonVariant } from "../components/RefreshButton";
export { useRefreshSpin, DEFAULT_REFRESH_SPIN_MS } from "./refreshSpin";
export type { UseRefreshSpinOptions, RefreshSpinState } from "./refreshSpin";
import type { SlotMap } from "@app/slots";
declare module "@app/slots" {
  interface SlotMap {

    "notifications": { kind: "list"; scope: "root" };
  }
}
export type { ButtonProps, ButtonVariant, ButtonSize } from "../components/Button";
export { Pill } from "../components/Pill";
export type { PillProps, PillTone } from "../components/Pill";
export { Toast } from "../components/Toast";
export { AnnouncementCard } from "../components/AnnouncementCard";
export type {
  AnnouncementCardProps,
  AnnouncementCardItem,
  AnnouncementCardAction,
  AnnouncementCardIcon,
} from "../components/AnnouncementCard";
export { Tooltip } from "../components/Tooltip";
export type { TooltipProps } from "../components/Tooltip";
export {
  DropdownMenu,
  DropdownMenuDivider,
  Menu,
  MenuTrigger,
  MenuPortal,
  MenuContent,
  MenuGroup,
  MenuLabel,
  MenuItem,
  MenuCheckboxItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuItemIndicator,
  MenuSeparator,
  MenuSub,
  MenuSubTrigger,
  MenuSubContent,
} from "../components/DropdownMenu";
export type { DropdownMenuProps } from "../components/DropdownMenu";
export { Select } from "../components/Select";
export type { SelectChangeEvent, SelectOption, SelectProps } from "../components/Select";
export { Modal } from "../components/Modal";
export type { ModalProps } from "../components/Modal";
export { Spinner } from "../components/Spinner";
export type { SpinnerProps } from "../components/Spinner";
export { ReadingIndicator } from "../components/ReadingIndicator";
export type { ReadingIndicatorProps } from "../components/ReadingIndicator";
export { CursorPointerGraphic } from "../components/CursorPointerGraphic";
export type { CursorPointerGraphicProps } from "../components/CursorPointerGraphic";
export { FilterableList } from "../components/FilterableList";
export type { FilterableListProps, FilterableListItem } from "../components/FilterableList";
export { ThemePreview } from "../components/ThemePreview";
export type { ThemePreviewProps, ThemePreviewToken } from "../components/ThemePreview";
export * from "../icons";
export { AnimatedTabs } from "../components/AnimatedTabs";
export type { AnimatedTabsProps, AnimatedTabsItem } from "../components/AnimatedTabs";
export {
  Skeleton,
  SkeletonTheme,
  SkeletonShapeBlock,
  SkeletonCard,
  SkeletonCardGrid,
} from "../components/Skeleton";
export type {
  SkeletonProps,
  SkeletonShape,
  SkeletonShapeProps,
  SkeletonCardProps,
  SkeletonCardGridProps,
  SkeletonCardVariant,
} from "../components/Skeleton";
export { KbdHint } from "../components/KbdHint";
export type { KbdHintProps } from "../components/KbdHint";
export { Marquee } from "../components/Marquee";
export { Resizable, clampWidth } from "../components/Resizable";
export type { ResizableProps } from "../components/Resizable";
export type { MarqueeProps } from "../components/Marquee";
export { Switch, type SwitchProps } from "../components/Switch";
export { Tabs, TabsList, TabsTrigger, TabsContent } from "../components/Tabs";
export {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
  AccordionHeader,
} from "../components/Accordion";
export { ToastNotifications } from "../components/Toast";
export { WorkbenchWatermark, type WorkbenchWatermarkProps } from "../components/WorkbenchWatermark";
export {
  resolveDefaultWatermarkEntries,
  resolveWatermarkBrandLabel,
  type WatermarkEntry,
  type WatermarkSurfaceKind,
} from "./watermarkEntries";
