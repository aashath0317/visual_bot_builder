import React, { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import {
  Save, FolderOpen, Trash2, ZoomIn, ZoomOut, Maximize2,
  Undo2, Code
} from 'lucide-react';
import ExportModal from './ExportModal';
import LoginModal from './LoginModal';
import NodeLibrary from './NodeLibrary';
import Canvas from './Canvas';
import PropertiesPanel from './PropertiesPanel';
import { useCanvasState } from './useCanvasState';

const VisualBuilder = () => {
  const state = useCanvasState();
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [token, setToken] = useState(() => localStorage.getItem('fydblock_token'));

  // Try to load saved strategy on mount
  useEffect(() => {
    state.loadStrategy();
  }, []);

  return (
    <>
      <Helmet>
        <title>Visual Bot Builder — Fydblock</title>
        <meta name="description" content="Drag-and-drop visual bot builder for algorithmic trading strategies." />
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>

      <div className="h-screen w-screen bg-[#0A0F12] text-white font-sans flex flex-col overflow-hidden selection:bg-[#00FF9D] selection:text-black relative z-0">
        
        {/* Background Depth Glow */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] bg-[#00FF9D] opacity-[0.02] blur-[120px] rounded-full pointer-events-none -z-10" />

        {/* ─── Top Toolbar ─── */}
        <div className="h-16 flex items-center justify-between px-6 bg-[#0E1418]/90 backdrop-blur-xl border-b border-white/[0.06] shadow-sm shrink-0 z-50">

          {/* Left: Logo + Strategy name */}
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <img src="/logo.png" alt="Fydblock" className="h-6 object-contain" />
            </div>

            <div className="h-5 w-px bg-white/[0.08]" />

            <input
              type="text"
              value={state.strategyName}
              onChange={(e) => state.setStrategyName(e.target.value)}
              className="bg-transparent text-white text-sm font-semibold outline-none border-b border-transparent hover:border-white/10 focus:border-[#00FF9D]/40 transition-colors px-1 py-0.5 max-w-[200px]"
              placeholder="Strategy Name"
            />
          </div>

          <div className="flex items-center gap-1">
            <ToolbarButton icon={Save} label="Save" onClick={() => { state.saveStrategy(); alert('Strategy saved locally!'); }} accent />
            <ToolbarButton icon={FolderOpen} label="Load" onClick={() => {
              const success = state.loadStrategy();
              if (!success) alert('No saved strategy found in your browser. Please save one first!');
            }} />
            <ToolbarButton icon={Trash2} label="Clear" onClick={() => {
              if (window.confirm('Clear the entire canvas?')) state.clearCanvas();
            }} danger />

            <div className="h-5 w-px bg-white/[0.06] mx-1" />

            <ToolbarButton icon={ZoomOut} onClick={state.zoomOut} />
            <span className="text-gray-500 text-[10px] font-mono w-8 text-center">
              {Math.round(state.zoom * 100)}%
            </span>
            <ToolbarButton icon={ZoomIn} onClick={state.zoomIn} />
            <ToolbarButton icon={Maximize2} onClick={state.resetZoom} />
          </div>

          {/* Right: Export button */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setExportModalOpen(true)}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#00FF9D]/10 border border-[#00FF9D]/20 text-[#00FF9D] text-[11px] font-bold hover:bg-[#00FF9D]/15 transition-all shadow-[0_0_15px_rgba(0,255,157,0.1)]"
            >
              <Code size={12} />
              Publish Bot
            </button>
          </div>
        </div>

        {/* ─── 3-Panel Layout ─── */}
        <div className="flex-1 flex min-h-0 relative z-10">
          {/* Left: Node Library */}
          <NodeLibrary />

          {/* Center: Canvas */}
          <Canvas
            nodes={state.nodes}
            connections={state.connections}
            selectedNodeIds={state.selectedNodeIds}
            connecting={state.connecting}
            pan={state.pan}
            zoom={state.zoom}
            setPan={state.setPan}
            setZoom={state.setZoom}
            addNode={state.addNode}
            moveNode={state.moveNode}
            updateNodesPosition={state.updateNodesPosition}
            selectNode={state.selectNode}
            setSelection={state.setSelection}
            startConnect={state.startConnect}
            finishConnect={state.finishConnect}
            cancelConnect={state.cancelConnect}
            deleteConnection={state.deleteConnection}
            deleteNodes={state.deleteNodes}
          />

          {/* Right: Properties */}
          <PropertiesPanel
            selectedNode={state.selectedNode}
            selectedNodeIds={state.selectedNodeIds}
            onUpdateConfig={state.updateNodeConfig}
            onDeleteNode={() => state.deleteNodes(state.selectedNodeIds)}
            onDeselect={() => state.setSelection([])}
          />
        </div>

        {/* Export Modal */}
        <ExportModal
          isOpen={exportModalOpen}
          onClose={() => setExportModalOpen(false)}
          nodes={state.nodes}
          connections={state.connections}
          strategyName={state.strategyName}
          token={token}
          onRequireLogin={() => setLoginModalOpen(true)}
        />

        {/* Login Modal */}
        <LoginModal
          isOpen={loginModalOpen}
          onClose={() => setLoginModalOpen(false)}
          onLoginSuccess={(newToken) => {
            setToken(newToken);
            localStorage.setItem('fydblock_token', newToken);
            setLoginModalOpen(false);
          }}
        />
      </div>
    </>
  );
};

// ─── Toolbar Button Component ───
const ToolbarButton = ({ icon: Icon, label, onClick, accent, danger }) => (
  <button
    onClick={onClick}
    className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all
      ${accent
        ? 'bg-[#00FF9D]/10 border border-[#00FF9D]/15 text-[#00FF9D] hover:bg-[#00FF9D]/15'
        : danger
          ? 'bg-red-500/5 border border-red-500/10 text-red-400 hover:bg-red-500/10'
          : 'bg-white/[0.03] border border-white/[0.05] text-gray-400 hover:text-gray-200 hover:bg-white/[0.06]'
      }`}
    title={label}
  >
    <Icon size={16} />
    {label && <span className="hidden md:inline">{label}</span>}
  </button>
);

export default VisualBuilder;
