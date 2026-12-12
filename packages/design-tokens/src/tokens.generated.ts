// GÉNÉRÉ par scripts/gen-tokens.mjs depuis design/tokens.json — ne pas modifier à la main.
export const tokens = {
  "version": "1.1.0",
  "color": {
    "brand": {
      "olive": "#3D4C24",
      "terracotta": "#A64B25",
      "gold": "#D99532",
      "cream": "#FAF4E8",
      "sand": "#E6D5BC",
      "charcoal": "#252A21"
    },
    "semantic": {
      "surface": "#FFFFFF",
      "muted": "#596047",
      "border": "#B7AB97",
      "success": "#35633D",
      "warning": "#815006",
      "danger": "#A52D32",
      "info": "#315D80",
      "onPrimary": "#FFFFFF",
      "focus": "#315D80"
    },
    "experience": {
      "public": "#397D24",
      "pro": "#B87500",
      "business": "#086B99"
    }
  },
  "font": {
    "display": "Lora",
    "body": "Inter",
    "arabic": "Noto Sans Arabic",
    "size": {
      "caption": 12,
      "small": 14,
      "body": 16,
      "subtitle": 18,
      "title": 24,
      "headline": 32,
      "display": 40
    },
    "lineHeight": {
      "body": 1.5,
      "heading": 1.25,
      "arabic": 1.7
    }
  },
  "space": [
    0,
    4,
    8,
    12,
    16,
    20,
    24,
    32,
    40,
    48,
    64
  ],
  "radius": {
    "small": 8,
    "medium": 12,
    "large": 16,
    "pill": 999
  },
  "touchTarget": 48,
  "breakpoint": {
    "tablet": 768,
    "desktop": 1024,
    "wide": 1440
  },
  "motion": {
    "fast": 120,
    "normal": 200,
    "slow": 300
  },
  "brandNote": "Accents UI proposés, non échantillonnés des PNG officiels; vérifier contrastes et cohérence avant usage."
} as const;
