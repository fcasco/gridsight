import {
  Activity,
  Compass,
  Hand,
  MapPin,
  MousePointer2,
  Ruler,
  Scan,
  Shapes,
  Spline,
} from 'lucide-react';
import React from 'react';
import type { ToolMode } from '../types/studio';

interface ToolRailProps {
  activeTool: ToolMode;
  onSelectTool: (tool: ToolMode) => void;
}

interface ToolDef {
  id: ToolMode;
  label: string;
  shortcut: string;
  description: string;
  icon: React.FC<{ className?: string }>;
}

export const TOOLS: ToolDef[] = [
  {
    id: 'select',
    label: 'Select',
    shortcut: 'V',
    description: 'Select & drag points',
    icon: MousePointer2,
  },
  {
    id: 'pan',
    label: 'Pan',
    shortcut: 'H',
    description: 'Drag canvas view',
    icon: Hand,
  },
  {
    id: 'ruler',
    label: 'Measure',
    shortcut: 'R',
    description: 'Distance, angle & ratio',
    icon: Ruler,
  },
  {
    id: 'sightline',
    label: 'Sightline',
    shortcut: 'L',
    description: 'Extend line & find crossings',
    icon: Spline,
  },
  {
    id: 'straightness',
    label: 'Straight',
    shortcut: 'S',
    description: 'Multi-point straightness check',
    icon: Activity,
  },
  {
    id: 'box',
    label: 'Box Ratio',
    shortcut: 'B',
    description: 'Feature W:H & center',
    icon: Scan,
  },
  {
    id: 'shape',
    label: 'Shapes',
    shortcut: 'O',
    description: 'Transparent rect, circle & polygons',
    icon: Shapes,
  },
  {
    id: 'angle',
    label: 'Angle',
    shortcut: 'A',
    description: '3-point corner angle',
    icon: Compass,
  },
  {
    id: 'pin',
    label: 'Pin',
    shortcut: 'P',
    description: 'Mark landmark coordinate',
    icon: MapPin,
  },
];

export const ToolRail: React.FC<ToolRailProps> = ({ activeTool, onSelectTool }) => {
  return (
    <>
      {/* Desktop Vertical Rail */}
      <aside
        aria-label="Drafting tools"
        className="hidden md:flex flex-col items-center gap-1.5 w-[72px] shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] py-3 px-2 overflow-y-auto"
      >
        {TOOLS.map((tool) => {
          const Icon = tool.icon;
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onSelectTool(tool.id)}
              title={`${tool.label} (${tool.shortcut}) — ${tool.description}`}
              className={`group flex flex-col items-center justify-center w-full py-2 px-1 rounded-lg transition-colors cursor-pointer ${
                active
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="mt-1 text-[10px] font-medium leading-none whitespace-nowrap">
                {tool.label}
              </span>
            </button>
          );
        })}
      </aside>

      {/* Mobile Bottom Ergonomic Thumb Toolbar */}
      <nav
        aria-label="Drafting tools"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 flex items-center justify-between overflow-x-auto border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0F1623]/95 backdrop-blur-md px-2 py-1"
      >
        {TOOLS.map((tool) => {
          const Icon = tool.icon;
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onSelectTool(tool.id)}
              className={`flex flex-col items-center justify-center min-w-[48px] min-h-[44px] px-1.5 py-1 rounded-lg transition-colors shrink-0 cursor-pointer ${
                active
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="mt-0.5 text-[10px] font-medium whitespace-nowrap">
                {tool.label}
              </span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
