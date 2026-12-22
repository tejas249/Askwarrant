/**
 * Site-wide icon set, backed by Phosphor (https://phosphoricons.com).
 * Uses the SSR build so icons work in both server and client components.
 * Names are kept short and descriptive; each has a default weight that suits where it's used.
 */
import type { Icon as PhosphorIcon, IconProps, IconWeight } from "@phosphor-icons/react";
import {
  ArrowRight as PArrowRight, ArrowUp as PArrowUp, CaretRight, ChartBar, ChatCircleText, Check as PCheck, CheckCircle,
  Clock as PClock, CloudArrowUp, Coins as PCoins, Database, DownloadSimple, Eye as PEye, FileArrowUp, FileText as PFileText, FolderSimple,
  Gauge as PGauge, LockSimple, MagnifyingGlass, Plus as PPlus, Pulse, Question, Quotes, SealCheck, ShieldCheck as PShieldCheck,
  ShieldWarning, SignOut, ArrowsSplit, ThumbsDown as PThumbsDown, ThumbsUp as PThumbsUp, Trash, Users as PUsers, Warning,
} from "@phosphor-icons/react/ssr";

export type { IconProps };

function icon(I: PhosphorIcon, weight: IconWeight = "regular") {
  const C = (props: IconProps) => <I weight={weight} {...props} />;
  C.displayName = I.displayName;
  return C;
}

// UI chrome
export const ArrowRight = icon(PArrowRight, "bold");
export const ArrowUp = icon(PArrowUp, "bold");
export const ChevronRight = icon(CaretRight, "bold");
export const Check = icon(PCheck, "bold");
export const Plus = icon(PPlus, "bold");
export const LogOut = icon(SignOut);
export const Trash2 = icon(Trash);
export const Lock = icon(LockSimple);
export const Download = icon(DownloadSimple);
export const Eye = icon(PEye);

// Navigation
export const MessageCircle = icon(ChatCircleText, "duotone");
export const FolderOpen = icon(FolderSimple, "duotone");
export const BarChart3 = icon(ChartBar, "duotone");

// Content & status
export const FileText = icon(PFileText, "duotone");
export const Users = icon(PUsers);
export const Quote = icon(Quotes, "duotone");
export const BadgeCheck = icon(SealCheck, "fill");
export const CheckCircle2 = icon(CheckCircle, "fill");
export const CircleHelp = icon(Question, "fill");
export const TriangleAlert = icon(Warning, "fill");
export const CloudUpload = icon(CloudArrowUp, "duotone");
export const Clock = icon(PClock);
export const Coins = icon(PCoins);
export const ThumbsUp = icon(PThumbsUp);
export const ThumbsDown = icon(PThumbsDown);

// Feature & metric icons
export const FileUp = icon(FileArrowUp, "duotone");
export const Search = icon(MagnifyingGlass, "duotone");
export const ShieldCheck = icon(PShieldCheck, "duotone");
export const ShieldAlert = icon(ShieldWarning, "duotone");
export const Gauge = icon(PGauge, "duotone");
export const Activity = icon(Pulse, "duotone");
export const Waypoints = icon(ArrowsSplit, "duotone");
export const GitBranch = icon(Database, "duotone");
