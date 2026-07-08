import React, { useState, useEffect, useRef } from 'react';
import {
  X, Copy, Check, Download, AlertTriangle, AlertCircle,
  CheckCircle, Database, ChevronRight, Terminal, Lock
} from 'lucide-react';
import { generateFydPayload } from './pythonCodeGen';

// ─── Simple Python/JSON Syntax Highlighter ───
const highlightSyntax = (code, language) => {
  if (!code) return '';

  // Escape HTML
  let html = code
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  if (language === 'python') {
    // Strings (triple-quoted first, then single/double)
    html = html.replace(/("""[\s\S]*?"""|'''[\s\S]*?''')/g, '<span class="syn-string">$1</span>');
    html = html.replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g, '<span class="syn-string">$1</span>');
    // Comments
    html = html.replace(/(#.*$)/gm, '<span class="syn-comment">$1</span>');
    // Keywords
    html = html.replace(/\b(import|from|as|def|async|await|return|if|else|elif|for|while|try|except|finally|with|class|pass|break|continue|not|and|or|is|in|True|False|None|raise|global|nonlocal|yield|lambda|assert)\b/g, '<span class="syn-keyword">$1</span>');
    // Built-in functions
    html = html.replace(/\b(print|len|str|int|float|bool|list|dict|set|tuple|range|type|hasattr|getattr|setattr|isinstance|super|open|format|sorted|enumerate|zip|map|filter|any|all|min|max|sum|abs|round)\b(?=\s*\()/g, '<span class="syn-builtin">$1</span>');
    // Decorators
    html = html.replace(/(@\w+)/g, '<span class="syn-decorator">$1</span>');
    // Numbers
    html = html.replace(/\b(\d+\.?\d*)\b/g, '<span class="syn-number">$1</span>');
    // f-strings markers
    html = html.replace(/(f)(["'])/g, '<span class="syn-fstring">$1</span>$2');
  } else if (language === 'json') {
    // Keys
    html = html.replace(/("[\w_]+")\s*:/g, '<span class="syn-json-key">$1</span>:');
    // String values
    html = html.replace(/:\s*("(?:[^"\\]|\\.)*")/g, ': <span class="syn-string">$1</span>');
    // Numbers
    html = html.replace(/:\s*(\d+\.?\d*)/g, ': <span class="syn-number">$1</span>');
    // Booleans
    html = html.replace(/:\s*(true|false|null)/g, ': <span class="syn-keyword">$1</span>');
  } else if (language === 'env') {
    // Comments
    html = html.replace(/(#.*$)/gm, '<span class="syn-comment">$1</span>');
    // Keys
    html = html.replace(/^(\w+)=/gm, '<span class="syn-json-key">$1</span>=');
    // Values
    html = html.replace(/=(.*$)/gm, '=<span class="syn-string">$1</span>');
  } else if (language === 'txt') {
    // Comments
    html = html.replace(/(#.*$)/gm, '<span class="syn-comment">$1</span>');
    // Package names
    html = html.replace(/^(\w[\w-]*)/gm, '<span class="syn-keyword">$1</span>');
    // Version specifiers
    html = html.replace(/(>=|==|~=|!=|<=|<|>)([\d.]+)/g, '<span class="syn-number">$1$2</span>');
  }

  return html;
};

// ─── Export Modal Component ───
const ExportModal = ({ 
  isOpen, 
  onClose, 
  nodes, 
  connections, 
  strategyName, 
  token, 
  onRequireLogin,
  showToast
}) => {
  const [copied, setCopied] = useState(false);
  const [generatedData, setGeneratedData] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const codeRef = useRef(null);

  // Generate code when modal opens
  useEffect(() => {
    if (isOpen && nodes) {
      const result = generateFydPayload(nodes, connections, strategyName);
      setGeneratedData(result);
    }
  }, [isOpen, nodes, connections, strategyName]);

  if (!isOpen || !generatedData) return null;

  const { rawPayload, encryptedFyd, validation } = generatedData;
  
  // Hide code from UI
  const displayPayload = { ...rawPayload };
  if (displayPayload.code) {
    displayPayload.code = "<compiled_execution_binary_hidden>";
  }
  const displayPayloadString = JSON.stringify(displayPayload, null, 2);

  // Copy to clipboard
  const handleCopy = () => {
    if (codeRef.current) {
      const textarea = document.createElement('textarea');
      textarea.value = displayPayloadString;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDownloadJson = () => {
    const filename = `${strategyName ? strategyName.replace(/\s+/g, '_').toLowerCase() : 'strategy'}_payload.json`;
    const blob = new Blob([displayPayloadString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Mock Save to Database (unencrypted)
  const handleSaveToDatabase = async () => {
    if (!token) {
      onRequireLogin();
      return;
    }

    setIsSaving(true);
    try {
      const response = await fetch('https://api.fydblock.com/api/user/bot/visual', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          name: rawPayload.metadata.name,
          type: 'VISUAL_STRATEGY',
          strategy_config: rawPayload,
        })
      });
      
      if (!response.ok) {
        throw new Error(`Failed to save: ${response.statusText}`);
      }
      
      showToast('Strategy successfully published to your Fydblock account!', 'success');
      onClose();
    } catch (error) {
      console.error("Publish to database error:", error);
      // For the sake of demonstration if backend is down:
      showToast(`Publish simulated (API failed: ${error.message})`, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] animate-fade-in"
        onClick={onClose}
      />

      {/* Modal */}
      <div className="fixed inset-4 md:inset-8 lg:inset-12 xl:inset-16 z-[101] flex items-center justify-center animate-scale-in">
        <div className="w-full h-full max-w-[1200px] max-h-[800px] bg-[#0E1418]/95 backdrop-blur-2xl border border-white/[0.08] rounded-2xl shadow-2xl flex flex-col overflow-hidden">
          
          {/* ─── Header ─── */}
          <div className="px-6 py-4 flex items-center justify-between border-b border-white/[0.06] shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#00FF9D]/10 border border-[#00FF9D]/20 flex items-center justify-center">
                <Terminal size={18} className="text-[#00FF9D]" />
              </div>
              <div>
                <h2 className="text-white text-sm font-bold">Export Python Bot</h2>
                <p className="text-gray-500 text-[10px] mt-0.5">
                  {strategyName || 'Untitled Strategy'} • {nodes.length} nodes • {connections.length} connections
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-white/5 transition-colors text-gray-500 hover:text-white"
            >
              <X size={18} />
            </button>
          </div>

          {/* ─── Validation Banner ─── */}
          {(validation.errors.length > 0 || validation.warnings.length > 0) && (
            <div className="px-6 py-3 border-b border-white/[0.06] space-y-1.5 shrink-0">
              {validation.errors.map((e, i) => (
                <div key={`err-${i}`} className="flex items-center gap-2 text-red-400 text-[11px]">
                  <AlertCircle size={13} className="shrink-0" />
                  <span>{e.message}</span>
                </div>
              ))}
              {validation.warnings.map((w, i) => (
                <div key={`warn-${i}`} className="flex items-center gap-2 text-amber-400 text-[11px]">
                  <AlertTriangle size={13} className="shrink-0" />
                  <span>{w.message}</span>
                </div>
              ))}
              {validation.isValid && validation.warnings.length === 0 && (
                <div className="flex items-center gap-2 text-[#00FF9D] text-[11px]">
                  <CheckCircle size={13} className="shrink-0" />
                  <span>Strategy is valid and ready to export</span>
                </div>
              )}
            </div>
          )}

          {/* ─── Body ─── */}
          <div className="flex-1 flex min-h-0">
            
            {/* ─── Sidebar Info ─── */}
            <div className="w-56 border-r border-white/[0.06] py-4 px-4 shrink-0 flex flex-col bg-black/20">
              <div className="mb-6">
                <h3 className="text-white text-xs font-bold mb-1">Architecture</h3>
                <p className="text-gray-400 text-[10px] leading-relaxed">
                  This visual strategy is compiled into a high-performance JSON payload.
                </p>
              </div>

              <div className="space-y-4">
                <div className="bg-[#00FF9D]/5 border border-[#00FF9D]/10 rounded-xl p-3">
                  <div className="flex items-center gap-2 mb-1.5">
                    <Lock size={12} className="text-[#00FF9D]" />
                    <span className="text-[#00FF9D] text-[10px] font-bold">.fyd Encryption</span>
                  </div>
                  <p className="text-gray-400 text-[9px] leading-relaxed">
                    When synced, strategies are compiled into AES-256 encrypted <span className="font-mono text-gray-300">.fyd</span> payloads that can only be executed by the Fydblock Backtest Engine locally.
                  </p>
                </div>

                <div className="bg-white/5 border border-white/10 rounded-xl p-3">
                  <div className="flex items-center gap-2 mb-1.5">
                    <Database size={12} className="text-white" />
                    <span className="text-white text-[10px] font-bold">Cloud Sync</span>
                  </div>
                  <p className="text-gray-400 text-[9px] leading-relaxed">
                    Publishing to database securely syncs the unencrypted strategy configuration to your Fydblock account for live execution.
                  </p>
                </div>
              </div>
            </div>

            {/* ─── Code Preview ─── */}
            <div className="flex-1 flex flex-col min-w-0">
              {/* Code toolbar */}
              <div className="px-4 py-2 flex items-center justify-between border-b border-white/[0.06] shrink-0 bg-black/20">
                <div className="flex items-center gap-2">
                  <span className="text-gray-500 text-[10px] font-mono">strategy_payload.json (Preview)</span>
                  <span className="text-gray-700 text-[10px]">•</span>
                  <span className="text-gray-600 text-[10px]">{displayPayloadString.split('\n').length} lines</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={handleCopy}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-bold transition-all ${
                      copied
                        ? 'bg-[#00FF9D]/15 text-[#00FF9D] border border-[#00FF9D]/30'
                        : 'bg-white/[0.04] text-gray-400 hover:text-white hover:bg-white/[0.08] border border-white/[0.06]'
                    }`}
                  >
                    {copied ? <Check size={12} /> : <Copy size={12} />}
                    {copied ? 'Copied!' : 'Copy JSON'}
                  </button>
                </div>
              </div>

              {/* Code content with line numbers */}
              <div ref={codeRef} className="flex-1 overflow-auto custom-scrollbar" data-lenis-prevent="true" onWheel={(e) => e.stopPropagation()}>
                <div className="flex min-h-full">
                  {/* Line numbers */}
                  <div className="sticky left-0 shrink-0 bg-[#0A0E11] border-r border-white/[0.04] select-none">
                    {displayPayloadString.split('\n').map((_, i) => (
                      <div key={i} className="px-3 text-right text-gray-700 text-[11px] font-mono leading-[1.6]">
                        {i + 1}
                      </div>
                    ))}
                  </div>
                  {/* Code */}
                  <pre className="flex-1 px-4 py-0 text-[11px] font-mono leading-[1.6] text-gray-300 whitespace-pre overflow-x-auto">
                    <code
                      className="text-[11px] font-mono leading-relaxed"
                      dangerouslySetInnerHTML={{
                        __html: highlightSyntax(displayPayloadString, 'json'),
                      }}
                    />
                  </pre>
                </div>
              </div>
            </div>
          </div>

          {/* ─── Footer ─── */}
          <div className="px-6 py-4 border-t border-white/[0.06] flex items-center justify-between bg-black/40 shrink-0">
            <span className="text-gray-500 text-[10px]">
              Ready to deploy? Download preview or publish to cloud.
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={handleCopy}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-white/[0.05] hover:bg-white/[0.1] text-gray-400 hover:text-white text-[10px] font-bold transition-colors uppercase tracking-wider"
              >
                {copied ? <Check size={12} className="text-[#00FF9D]" /> : <Copy size={12} />}
                {copied ? <span className="text-[#00FF9D]">Copied</span> : <span>Copy JSON</span>}
              </button>
              <button
                onClick={handleDownloadJson}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-white/[0.04] border border-white/[0.06] text-white text-[11px] font-medium hover:bg-white/[0.08] transition-all"
              >
                <Download size={14} className="text-gray-400" />
                Download JSON
              </button>
              <button
                onClick={handleSaveToDatabase}
                disabled={isSaving}
                className="flex items-center gap-2 px-5 py-2 rounded-lg bg-[#00FF9D]/10 border border-[#00FF9D]/25 text-[#00FF9D] text-[11px] font-bold hover:bg-[#00FF9D]/20 transition-all shadow-[0_0_20px_rgba(0,255,157,0.1)] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Database size={14} />
                {isSaving ? 'Publishing...' : 'Publish to Fydblock'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ─── Inline Styles for Syntax Highlighting ─── */}
      <style>{`
        .syn-keyword { color: #c792ea; font-weight: 600; }
        .syn-string { color: #c3e88d; }
        .syn-comment { color: #546e7a; font-style: italic; }
        .syn-number { color: #f78c6c; }
        .syn-builtin { color: #82aaff; }
        .syn-decorator { color: #ffcb6b; }
        .syn-fstring { color: #89ddff; }
        .syn-json-key { color: #82aaff; }

        @keyframes fade-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes scale-in {
          from { opacity: 0; transform: scale(0.95); }
          to { opacity: 1; transform: scale(1); }
        }
        .animate-fade-in { animation: fade-in 0.2s ease-out; }
        .animate-scale-in { animation: scale-in 0.25s ease-out; }
      `}</style>
    </>
  );
};

export default ExportModal;
