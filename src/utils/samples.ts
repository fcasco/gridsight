import type { Annotation } from '../types/studio';

export interface SampleLogo {
  id: string;
  name: string;
  subtitle: string;
  width: number;
  height: number;
  dataUrl: string;
  starterAnnotations: Annotation[];
  starterBaseUnitId?: string;
}

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

const CROWN_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">
  <defs>
    <linearGradient id="goldMain" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#FDE68A"/>
      <stop offset="50%" stop-color="#F59E0B"/>
      <stop offset="100%" stop-color="#B45309"/>
    </linearGradient>
    <linearGradient id="goldDark" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#D97706"/>
      <stop offset="100%" stop-color="#78350F"/>
    </linearGradient>
  </defs>
  <rect width="1000" height="1000" fill="#182030"/>
  <!-- Main Crown Body -->
  <path d="M 210 680 L 140 340 L 335 480 L 500 220 L 665 480 L 860 340 L 790 680 Z"
        fill="url(#goldMain)" stroke="#FEF3C7" stroke-width="8" stroke-linejoin="round"/>
  <!-- Inner Facets -->
  <path d="M 500 220 L 500 680 L 210 680 L 335 480 Z" fill="#000000" fill-opacity="0.14"/>
  <path d="M 335 480 L 500 680 L 665 480 L 500 220 Z" fill="#FFFFFF" fill-opacity="0.08"/>
  <!-- Crown Base Band -->
  <rect x="200" y="696" width="600" height="72" rx="10" fill="url(#goldDark)" stroke="#FDE68A" stroke-width="6"/>
  <rect x="224" y="716" width="552" height="32" rx="4" fill="#92400E" stroke="#FCD34D" stroke-width="3"/>
  <!-- Tip Jewels -->
  <circle cx="140" cy="316" r="24" fill="#38BDF8" stroke="#E0F2FE" stroke-width="5"/>
  <circle cx="500" cy="190" r="30" fill="#F43F5E" stroke="#FFE4E6" stroke-width="6"/>
  <circle cx="860" cy="316" r="24" fill="#38BDF8" stroke="#E0F2FE" stroke-width="5"/>
  <!-- Center Diamond & Band Jewels -->
  <polygon points="500,455 540,515 500,575 460,515" fill="#38BDF8" stroke="#E0F2FE" stroke-width="5"/>
  <circle cx="320" cy="732" r="12" fill="#E0F2FE"/>
  <circle cx="500" cy="732" r="14" fill="#FDA4AF"/>
  <circle cx="680" cy="732" r="12" fill="#E0F2FE"/>
</svg>
`;

const MOTORSPORT_SHIELD_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">
  <rect width="1000" height="1000" fill="#141821"/>
  <!-- Outer Shield -->
  <path d="M 200 170 L 800 170 L 800 520 C 800 710 500 850 500 850 C 500 850 200 710 200 520 Z"
        fill="#1E293B" stroke="#F8FAFC" stroke-width="14" stroke-linejoin="round"/>
  <!-- Diagonal Racing Stripes -->
  <polygon points="240,210 380,210 240,460" fill="#EF4444"/>
  <polygon points="415,210 530,210 240,620 240,495" fill="#F8FAFC"/>
  <polygon points="565,210 660,210 330,720 265,650" fill="#0EA5E9"/>
  <!-- Center Chevron -->
  <path d="M 420 560 L 560 410 L 760 410 L 760 515 L 610 515 L 490 645 Z" fill="#F59E0B"/>
  <!-- Horizontal Bar -->
  <rect x="200" y="210" width="600" height="28" fill="#0F172A" opacity="0.45"/>
</svg>
`;

const FALCON_EMBLEM_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">
  <rect width="1000" height="1000" fill="#111827"/>
  <polygon points="500,130 850,330 740,780 500,880 260,780 150,330" fill="#1F2937" stroke="#38BDF8" stroke-width="10"/>
  <!-- Left Wing -->
  <polygon points="200,360 460,290 420,440 250,480" fill="#E2E8F0"/>
  <polygon points="260,510 430,470 460,640 310,670" fill="#94A3B8"/>
  <!-- Right Wing -->
  <polygon points="800,360 540,290 580,440 750,480" fill="#CBD5E1"/>
  <polygon points="740,510 570,470 540,640 690,670" fill="#64748B"/>
  <!-- Center Head / Beak -->
  <polygon points="500,220 575,380 500,560 425,380" fill="#38BDF8"/>
  <polygon points="500,585 555,730 500,820 445,730" fill="#F59E0B"/>
</svg>
`;

export const SAMPLE_LOGOS: SampleLogo[] = [
  {
    id: 'royal-crown',
    name: 'Royal Crown Crest',
    subtitle: '1000 × 1000 · Symmetrical emblem with angled spikes & base',
    width: 1000,
    height: 1000,
    dataUrl: svgToDataUrl(CROWN_SVG),
    starterBaseUnitId: 'demo-ruler-base',
    starterAnnotations: [
      {
        id: 'demo-ruler-base',
        type: 'ruler',
        name: 'Crown Base Width',
        p1: { x: 0.2, y: 0.768 },
        p2: { x: 0.8, y: 0.768 },
        color: '#22D3EE',
        visible: true,
      },
      {
        id: 'demo-sightline-left',
        type: 'sightline',
        name: 'Left Flank Extension',
        p1: { x: 0.21, y: 0.68 },
        p2: { x: 0.14, y: 0.34 },
        extendBoth: true,
        color: '#F59E0B',
        visible: true,
      },
      {
        id: 'demo-sightline-peak',
        type: 'sightline',
        name: 'Center Peak Slope',
        p1: { x: 0.335, y: 0.48 },
        p2: { x: 0.5, y: 0.22 },
        extendBoth: true,
        color: '#FB7185',
        visible: true,
      },
    ],
  },
  {
    id: 'apex-shield',
    name: 'Apex Motorsport Shield',
    subtitle: '1000 × 1000 · Diagonal racing stripes & bevels',
    width: 1000,
    height: 1000,
    dataUrl: svgToDataUrl(MOTORSPORT_SHIELD_SVG),
    starterAnnotations: [],
  },
  {
    id: 'geometric-falcon',
    name: 'Geometric Falcon',
    subtitle: '1000 × 1000 · Polygonal wing & axis alignment study',
    width: 1000,
    height: 1000,
    dataUrl: svgToDataUrl(FALCON_EMBLEM_SVG),
    starterAnnotations: [],
  },
];
