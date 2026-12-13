import type { FontFamilyId, LogoVariantId, ReadingWidthId, ThemeId } from "../types/vault";

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  subtitle: string;
  isLight: boolean;
  swatches: [string, string, string];
  recommendedLogo: LogoVariantId;
}

export interface LogoVariantMeta {
  id: LogoVariantId;
  name: string;
  subtitle: string;
  bg: string;
  hexStroke: string;
  hexGlow: string;
  docStroke: string;
  lockFill: string;
  keyhole: string;
}

export const CURATED_THEMES: ThemeMeta[] = [
  {
    id: "liquid-obsidian",
    name: "Liquid Obsidian",
    subtitle: "Vidrio oscuro elegante + Esmeralda Neón",
    isLight: false,
    swatches: ["#070A0F", "#111822", "#10F5A0"],
    recommendedLogo: "obsidian-emerald",
  },
  {
    id: "cyberpunk-neon",
    name: "Cyberpunk Neon",
    subtitle: "Contraste eléctrico cian y magenta",
    isLight: false,
    swatches: ["#090612", "#170F2B", "#00F0FF"],
    recommendedLogo: "cyberpunk-neon",
  },
  {
    id: "emerald-velvet",
    name: "Emerald Velvet",
    subtitle: "Bosque profundo y oro champán",
    isLight: false,
    swatches: ["#06130E", "#0D241B", "#D4AF37"],
    recommendedLogo: "emerald-velvet",
  },
  {
    id: "nord-frost",
    name: "Nord Frost",
    subtitle: "Hielo ártico de baja fatiga visual",
    isLight: false,
    swatches: ["#1B222C", "#242D3A", "#88C0D0"],
    recommendedLogo: "nord-frost",
  },
  {
    id: "parchment-ivory",
    name: "Parchment Ivory",
    subtitle: "Editorial cálido claro para diario",
    isLight: true,
    swatches: ["#F6F1E7", "#FFFDF9", "#1E6B52"],
    recommendedLogo: "parchment-editorial",
  },
  {
    id: "oled-pitch-black",
    name: "OLED Pitch Black",
    subtitle: "Negro puro 0% brillo + sigilo OPSEC",
    isLight: false,
    swatches: ["#000000", "#0A0C10", "#10F5A0"],
    recommendedLogo: "stealth-monochrome",
  },
];

export const LOGO_VARIANTS: LogoVariantMeta[] = [
  {
    id: "obsidian-emerald",
    name: "Obsidian Emerald",
    subtitle: "Logo insignia original plata & esmeralda",
    bg: "#070B10",
    hexStroke: "#10F5A0",
    hexGlow: "rgba(16, 245, 160, 0.55)",
    docStroke: "#DCE7E3",
    lockFill: "#1A252B",
    keyhole: "#10F5A0",
  },
  {
    id: "cyberpunk-neon",
    name: "Cyberpunk Neon",
    subtitle: "Hexágono holográfico cian & magenta",
    bg: "#0B0718",
    hexStroke: "#00F0FF",
    hexGlow: "rgba(255, 42, 133, 0.6)",
    docStroke: "#FF2A85",
    lockFill: "#1E1238",
    keyhole: "#00F0FF",
  },
  {
    id: "emerald-velvet",
    name: "Emerald Velvet",
    subtitle: "Esmeralda terciopelo y oro cepillado",
    bg: "#092118",
    hexStroke: "#E5C158",
    hexGlow: "rgba(212, 175, 55, 0.5)",
    docStroke: "#F3DFA2",
    lockFill: "#2A2414",
    keyhole: "#E5C158",
  },
  {
    id: "nord-frost",
    name: "Nord Frost",
    subtitle: "Titanio helado y azul ártico",
    bg: "#1D2633",
    hexStroke: "#88C0D0",
    hexGlow: "rgba(136, 192, 208, 0.45)",
    docStroke: "#E5E9F0",
    lockFill: "#2E3A4B",
    keyhole: "#88C0D0",
  },
  {
    id: "parchment-editorial",
    name: "Parchment Editorial",
    subtitle: "Marfil cálido, tinta obsidiana y bronce",
    bg: "#F3ECE0",
    hexStroke: "#1C1E22",
    hexGlow: "rgba(154, 107, 47, 0.3)",
    docStroke: "#9A6B2F",
    lockFill: "#24221E",
    keyhole: "#E6C78A",
  },
  {
    id: "stealth-monochrome",
    name: "Stealth Monochrome",
    subtitle: "Titanio minimalista OLED para máxima discreción",
    bg: "#000000",
    hexStroke: "#7A8490",
    hexGlow: "rgba(150, 160, 175, 0.25)",
    docStroke: "#A7B0BC",
    lockFill: "#141619",
    keyhole: "#D2D7DF",
  },
];

export const FONT_FAMILIES: { id: FontFamilyId; label: string; sample: string }[] = [
  { id: "sans", label: "Sans Moderna", sample: "Inter / System UI" },
  { id: "serif", label: "Serif Editorial", sample: "Diario & Lectura" },
  { id: "mono", label: "Monospace Técnica", sample: "Código & Cripto" },
];

export const READING_WIDTHS: { id: ReadingWidthId; label: string; maxWidth: string }[] = [
  { id: "narrow", label: "Editorial (680px)", maxWidth: "680px" },
  { id: "comfortable", label: "Cómodo (860px)", maxWidth: "860px" },
  { id: "full", label: "Ancho Completo", maxWidth: "100%" },
];

export const COVER_BANNERS: { id: string; label: string; gradient: string }[] = [
  {
    id: "obsidian-mesh",
    label: "Malla Esmeralda",
    gradient:
      "radial-gradient(circle at 20% 20%, rgba(16,245,160,0.32), transparent 55%), radial-gradient(circle at 80% 30%, rgba(14,165,233,0.22), transparent 55%), linear-gradient(135deg, #070B12 0%, #0D1B22 100%)",
  },
  {
    id: "cyber-pulse",
    label: "Pulso Neón",
    gradient:
      "radial-gradient(circle at 15% 50%, rgba(0,240,255,0.34), transparent 50%), radial-gradient(circle at 85% 40%, rgba(255,42,133,0.30), transparent 55%), linear-gradient(135deg, #0B0617 0%, #1B0E30 100%)",
  },
  {
    id: "velvet-gold",
    label: "Esmeralda & Oro",
    gradient:
      "radial-gradient(circle at 30% 30%, rgba(212,175,55,0.28), transparent 55%), linear-gradient(135deg, #071913 0%, #123126 100%)",
  },
  {
    id: "arctic-aurora",
    label: "Aurora Ártica",
    gradient:
      "radial-gradient(circle at 70% 25%, rgba(136,192,208,0.35), transparent 55%), linear-gradient(135deg, #182230 0%, #243447 100%)",
  },
  {
    id: "amber-horizon",
    label: "Horizonte Ámbar",
    gradient:
      "radial-gradient(circle at 25% 40%, rgba(245,158,11,0.30), transparent 55%), linear-gradient(135deg, #1C130A 0%, #2F1E0E 100%)",
  },
];
