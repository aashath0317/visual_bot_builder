/**
 * pythonCodeGen.js
 * 
 * Generates a complete runnable Python crypto trading bot from the visual node graph.
 * Architecture modeled after the Fydblock gridbot EA:
 *   - ccxt.pro for exchange connectivity (WebSocket streams)
 *   - asyncio event loop
 *   - dotenv for API keys
 *   - JSON config file
 *   - Structured logging
 */

import { NODE_REGISTRY } from './nodeTypes';
import CryptoJS from 'crypto-js';

// The shared secret key for AES encryption (must match Backtest Engine's decryption key)
const FYDBLOCK_SECRET_KEY = 'FYDBLOCK_BACKTEST_SECRET_2026';

// ─── Topological Sort ───
// Orders nodes so dependencies (data sources) come before consumers (indicators → logic → execution)
const topologicalSort = (nodes, connections) => {
  const graph = {};
  const inDegree = {};

  nodes.forEach(n => {
    graph[n.id] = [];
    inDegree[n.id] = 0;
  });

  connections.forEach(conn => {
    if (graph[conn.fromNode]) {
      graph[conn.fromNode].push(conn.toNode);
    }
    if (inDegree[conn.toNode] !== undefined) {
      inDegree[conn.toNode]++;
    }
  });

  const queue = Object.keys(inDegree).filter(id => inDegree[id] === 0);
  const sorted = [];

  while (queue.length > 0) {
    const current = queue.shift();
    sorted.push(current);
    (graph[current] || []).forEach(neighbor => {
      inDegree[neighbor]--;
      if (inDegree[neighbor] === 0) {
        queue.push(neighbor);
      }
    });
  }

  // Add any remaining nodes (disconnected)
  nodes.forEach(n => {
    if (!sorted.includes(n.id)) {
      sorted.push(n.id);
    }
  });

  return sorted;
};

// ─── Variable Name Generator ───
const varName = (node) => {
  const def = NODE_REGISTRY[node.type];
  const label = (def?.label || node.type).toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_');
  const shortId = node.id.replace('node-', '');
  return `${label}_${shortId}`;
};

// ─── Get upstream connection variable for a port ───
const getInputVar = (node, portName, connections, nodeMap) => {
  const conn = connections.find(c => c.toNode === node.id && c.toPort === portName);
  if (!conn) return 'None';

  const fromNode = nodeMap[conn.fromNode];
  if (!fromNode) return 'None';

  const fromDef = NODE_REGISTRY[fromNode.type];
  if (!fromDef) return 'None';

  const base = varName(fromNode);

  // If the source node has multiple outputs, qualify with port name
  if (fromDef.outputs.length > 1) {
    return `${base}_${conn.fromPort}`;
  }
  return base;
};

// ─── Node Code Generators ───
const nodeGenerators = {
  // ── Data Sources ──
  price_feed: (node, _connections, _nodeMap) => {
    const v = varName(node);
    return [
      `    # ─── Price Feed: ${node.config.pair} on ${node.config.exchange} ───`,
      `    ticker = await exchange.watch_ticker(CONFIG["pair"])`,
      `    ${v} = ticker["last"]`,
      `    ohlcv = await exchange.fetch_ohlcv(CONFIG["pair"], CONFIG.get("timeframe", "1m"), limit=100)`,
      `    df = pd.DataFrame(ohlcv, columns=["timestamp", "open", "high", "low", "close", "volume"])`,
      `    close_prices = df["close"]`,
      `    logging.info(f"📊 {CONFIG['pair']} Price: {${v}}")`,
    ];
  },

  order_book: (node, _connections, _nodeMap) => {
    const v = varName(node);
    return [
      `    # ─── Order Book: ${node.config.pair} ───`,
      `    order_book_data = await exchange.watch_order_book(CONFIG["pair"], limit=${node.config.depth || 20})`,
      `    ${v}_bids = order_book_data["bids"]`,
      `    ${v}_asks = order_book_data["asks"]`,
      `    logging.info(f"📖 Order Book: {len(${v}_bids)} bids, {len(${v}_asks)} asks")`,
    ];
  },

  wallet_balance: (node, _connections, _nodeMap) => {
    const v = varName(node);
    return [
      `    # ─── Wallet Balance ───`,
      `    balance_data = await exchange.fetch_balance()`,
      `    ${v} = float(balance_data.get("${node.config.currency}", {}).get("free", 0.0))`,
      `    logging.info(f"💰 ${node.config.currency} Balance: {${v}}")`,
    ];
  },

  // ── Indicators ──
  rsi: (node, connections, nodeMap) => {
    const v = varName(node);
    const input = getInputVar(node, 'price', connections, nodeMap);
    return [
      `    # ─── RSI (Period: ${node.config.period}) ───`,
      `    if len(close_prices) >= ${node.config.period}:`,
      `        rsi_indicator = ta.momentum.RSIIndicator(close_prices, window=${node.config.period})`,
      `        ${v} = rsi_indicator.rsi().iloc[-1]`,
      `    else:`,
      `        ${v} = 50.0  # Default neutral`,
      `    logging.info(f"📈 RSI({${node.config.period}}): {${v}:.2f}")`,
    ];
  },

  moving_avg: (node, connections, nodeMap) => {
    const v = varName(node);
    const maType = node.config.type || 'SMA';
    let indicatorClass;
    if (maType === 'EMA') indicatorClass = 'ta.trend.EMAIndicator';
    else if (maType === 'WMA') indicatorClass = 'ta.trend.WMAIndicator';
    else indicatorClass = 'ta.trend.SMAIndicator';

    const methodName = maType === 'EMA' ? 'ema_indicator' : maType === 'WMA' ? 'wma_indicator' : 'sma_indicator';

    return [
      `    # ─── ${maType} (Period: ${node.config.period}) ───`,
      `    if len(close_prices) >= ${node.config.period}:`,
      `        ma_calc = ${indicatorClass}(close_prices, window=${node.config.period})`,
      `        ${v} = ma_calc.${methodName}().iloc[-1]`,
      `    else:`,
      `        ${v} = close_prices.iloc[-1] if len(close_prices) > 0 else 0.0`,
      `    logging.info(f"📉 ${maType}({${node.config.period}}): {${v}:.2f}")`,
    ];
  },

  macd: (node, connections, nodeMap) => {
    const v = varName(node);
    return [
      `    # ─── MACD (${node.config.fast}/${node.config.slow}/${node.config.signal}) ───`,
      `    if len(close_prices) >= ${node.config.slow}:`,
      `        macd_calc = ta.trend.MACD(close_prices, window_fast=${node.config.fast}, window_slow=${node.config.slow}, window_sign=${node.config.signal})`,
      `        ${v}_macd = macd_calc.macd().iloc[-1]`,
      `        ${v}_signal = macd_calc.macd_signal().iloc[-1]`,
      `        ${v}_histogram = macd_calc.macd_diff().iloc[-1]`,
      `    else:`,
      `        ${v}_macd = ${v}_signal = ${v}_histogram = 0.0`,
      `    logging.info(f"📊 MACD: {${v}_macd:.4f} | Signal: {${v}_signal:.4f} | Hist: {${v}_histogram:.4f}")`,
    ];
  },

  bollinger: (node, connections, nodeMap) => {
    const v = varName(node);
    return [
      `    # ─── Bollinger Bands (Period: ${node.config.period}, StdDev: ${node.config.stdDev}) ───`,
      `    if len(close_prices) >= ${node.config.period}:`,
      `        bb_calc = ta.volatility.BollingerBands(close_prices, window=${node.config.period}, window_dev=${node.config.stdDev})`,
      `        ${v}_upper = bb_calc.bollinger_hband().iloc[-1]`,
      `        ${v}_middle = bb_calc.bollinger_mavg().iloc[-1]`,
      `        ${v}_lower = bb_calc.bollinger_lband().iloc[-1]`,
      `    else:`,
      `        ${v}_upper = ${v}_middle = ${v}_lower = 0.0`,
      `    logging.info(f"📊 Bollinger: Upper={${v}_upper:.2f} | Mid={${v}_middle:.2f} | Lower={${v}_lower:.2f}")`,
    ];
  },

  // ── Logic Controllers ──
  if_then: (node, connections, nodeMap) => {
    const v = varName(node);
    const condInput = getInputVar(node, 'condition', connections, nodeMap);
    const op = node.config.operator || '>';
    const val = node.config.value;
    return [
      `    # ─── IF/THEN: ${condInput} ${op} ${val} ───`,
      `    ${v}_true = False`,
      `    ${v}_false = False`,
      `    if ${condInput} is not None:`,
      `        if ${condInput} ${op} ${val}:`,
      `            ${v}_true = True`,
      `            logging.info(f"✅ Condition TRUE: {${condInput}} ${op} ${val}")`,
      `        else:`,
      `            ${v}_false = True`,
      `            logging.info(f"❌ Condition FALSE: {${condInput}} ${op} ${val}")`,
    ];
  },

  and_or: (node, connections, nodeMap) => {
    const v = varName(node);
    const inputA = getInputVar(node, 'a', connections, nodeMap);
    const inputB = getInputVar(node, 'b', connections, nodeMap);
    const gate = (node.config.gate || 'AND').toLowerCase();

    let pyOp;
    if (gate === 'and') pyOp = 'and';
    else if (gate === 'or') pyOp = 'or';
    else if (gate === 'xor') pyOp = '^';
    else if (gate === 'nand') pyOp = 'and';  // We'll negate after

    const nand = gate === 'nand';
    return [
      `    # ─── ${node.config.gate} Gate ───`,
      `    ${v} = ${nand ? 'not ' : ''}(bool(${inputA}) ${pyOp} bool(${inputB}))`,
      `    logging.info(f"🔀 ${node.config.gate}: {${inputA}} ${node.config.gate} {${inputB}} = {${v}}")`,
    ];
  },

  threshold: (node, connections, nodeMap) => {
    const v = varName(node);
    const input = getInputVar(node, 'value', connections, nodeMap);
    return [
      `    # ─── Threshold: ${node.config.threshold} ───`,
      `    ${v}_above = False`,
      `    ${v}_below = False`,
      `    if ${input} is not None:`,
      `        if ${input} > ${node.config.threshold}:`,
      `            ${v}_above = True`,
      `        else:`,
      `            ${v}_below = True`,
      `    logging.info(f"📏 Threshold({${node.config.threshold}}): value={${input}}, above={${v}_above}")`,
    ];
  },

  compare: (node, connections, nodeMap) => {
    const v = varName(node);
    const inputA = getInputVar(node, 'a', connections, nodeMap);
    const inputB = getInputVar(node, 'b', connections, nodeMap);
    const op = node.config.operator || '>';
    return [
      `    # ─── Compare: A ${op} B ───`,
      `    ${v} = False`,
      `    if ${inputA} is not None and ${inputB} is not None:`,
      `        ${v} = (${inputA} ${op} ${inputB})`,
      `    logging.info(f"⚖️ Compare: {${inputA}} ${op} {${inputB}} = {${v}}")`,
    ];
  },

  // ── Execution ──
  market_buy: (node, connections, nodeMap) => {
    const v = varName(node);
    const trigger = getInputVar(node, 'trigger', connections, nodeMap);
    const amount = node.config.amount;
    const unit = node.config.unit || 'USDT';
    return [
      `    # ─── Market Buy (${amount} ${unit}) ───`,
      `    ${v} = None`,
      `    if ${trigger}:`,
      `        if DRY_RUN:`,
      `            logging.info(f"🧪 [DRY RUN] Would MARKET BUY ${amount} ${unit} of {CONFIG['pair']}")`,
      `            ${v} = {"id": "dry_run", "status": "simulated"}`,
      `        else:`,
      `            try:`,
      unit === 'USDT'
        ? `                current_price = (await exchange.fetch_ticker(CONFIG["pair"]))["last"]`
        : `                pass`,
      unit === 'USDT'
        ? `                buy_amount = ${amount} / current_price`
        : (unit === '%'
          ? `                balance = await exchange.fetch_balance()\n                available = float(balance.get(CONFIG["pair"].split("/")[1], {}).get("free", 0))\n                buy_amount = (available * ${amount} / 100) / (await exchange.fetch_ticker(CONFIG["pair"]))["last"]`
          : `                buy_amount = ${amount}`),
      `                ${v} = await exchange.create_market_buy_order(CONFIG["pair"], buy_amount)`,
      `                logging.info(f"✅ MARKET BUY executed: {${v}}")`,
      `            except Exception as e:`,
      `                logging.error(f"❌ Market Buy failed: {e}")`,
    ];
  },

  limit_sell: (node, connections, nodeMap) => {
    const v = varName(node);
    const trigger = getInputVar(node, 'trigger', connections, nodeMap);
    const amount = node.config.amount;
    const price = node.config.price;
    return [
      `    # ─── Limit Sell (${amount} @ ${price || 'market'}) ───`,
      `    ${v} = None`,
      `    if ${trigger}:`,
      `        if DRY_RUN:`,
      `            logging.info(f"🧪 [DRY RUN] Would LIMIT SELL ${amount} of {CONFIG['pair']} @ ${price || 'market price'}")`,
      `            ${v} = {"id": "dry_run", "status": "simulated"}`,
      `        else:`,
      `            try:`,
      `                sell_price = ${price || 0} if ${price || 0} > 0 else (await exchange.fetch_ticker(CONFIG["pair"]))["last"]`,
      `                sell_amount = ${amount} / sell_price if "${node.config.unit}" == "USDT" else ${amount}`,
      `                ${v} = await exchange.create_limit_sell_order(CONFIG["pair"], sell_amount, sell_price)`,
      `                logging.info(f"✅ LIMIT SELL placed: {${v}}")`,
      `            except Exception as e:`,
      `                logging.error(f"❌ Limit Sell failed: {e}")`,
    ];
  },

  dca_accumulate: (node, connections, nodeMap) => {
    const v = varName(node);
    const trigger = getInputVar(node, 'trigger', connections, nodeMap);
    return [
      `    # ─── DCA Accumulate (${node.config.amount} USDT every ${node.config.interval}) ───`,
      `    ${v} = None`,
      `    if ${trigger}:`,
      `        if DRY_RUN:`,
      `            logging.info(f"🧪 [DRY RUN] Would DCA BUY ${node.config.amount} USDT of {CONFIG['pair']}")`,
      `            ${v} = {"id": "dry_run", "status": "simulated"}`,
      `        else:`,
      `            try:`,
      `                current_price = (await exchange.fetch_ticker(CONFIG["pair"]))["last"]`,
      `                dca_amount = ${node.config.amount} / current_price`,
      `                ${v} = await exchange.create_market_buy_order(CONFIG["pair"], dca_amount)`,
      `                logging.info(f"✅ DCA BUY executed: {${v}}")`,
      `            except Exception as e:`,
      `                logging.error(f"❌ DCA Buy failed: {e}")`,
    ];
  },

  stop_loss: (node, connections, nodeMap) => {
    const v = varName(node);
    const trigger = getInputVar(node, 'trigger', connections, nodeMap);
    return [
      `    # ─── Stop Loss (${node.config.percentage}% drop) ───`,
      `    ${v} = None`,
      `    if ${trigger}:`,
      `        if not hasattr(run_strategy, "_entry_price") or run_strategy._entry_price is None:`,
      `            run_strategy._entry_price = (await exchange.fetch_ticker(CONFIG["pair"]))["last"]`,
      `        current = (await exchange.fetch_ticker(CONFIG["pair"]))["last"]`,
      `        drop_pct = ((run_strategy._entry_price - current) / run_strategy._entry_price) * 100`,
      `        if drop_pct >= ${node.config.percentage}:`,
      `            if DRY_RUN:`,
      `                logging.warning(f"🧪 [DRY RUN] STOP LOSS triggered! Price dropped {drop_pct:.2f}%")`,
      `            else:`,
      `                try:`,
      `                    balance = await exchange.fetch_balance()`,
      `                    base = CONFIG["pair"].split("/")[0]`,
      `                    crypto_balance = float(balance.get(base, {}).get("free", 0))`,
      `                    if crypto_balance > 0:`,
      `                        ${v} = await exchange.create_market_sell_order(CONFIG["pair"], crypto_balance)`,
      `                        logging.warning(f"🛑 STOP LOSS executed! Sold {crypto_balance} {base}")`,
      `                except Exception as e:`,
      `                    logging.error(f"❌ Stop Loss execution failed: {e}")`,
      `        else:`,
      `            logging.debug(f"📊 Stop Loss check: {drop_pct:.2f}% (threshold: ${node.config.percentage}%)")`,
    ];
  },
};

// ─── Validate the Graph ───
export const validateGraph = (nodes, connections) => {
  const warnings = [];
  const errors = [];

  if (nodes.length === 0) {
    errors.push({ type: 'error', message: 'Canvas is empty — add some nodes to build a strategy.' });
    return { warnings, errors, isValid: false };
  }

  // Check for data sources
  const dataSources = nodes.filter(n => ['price_feed', 'order_book', 'wallet_balance'].includes(n.type));
  if (dataSources.length === 0) {
    errors.push({ type: 'error', message: 'No data source node found. Add a Price Feed, Order Book, or Wallet Balance node.' });
  }

  // Check for execution nodes
  const execNodes = nodes.filter(n => ['market_buy', 'limit_sell', 'dca_accumulate', 'stop_loss'].includes(n.type));
  if (execNodes.length === 0) {
    warnings.push({ type: 'warning', message: 'No execution node found. The bot won\'t place any trades.' });
  }

  // Check for disconnected nodes
  const connectedIds = new Set();
  connections.forEach(c => { connectedIds.add(c.fromNode); connectedIds.add(c.toNode); });
  const disconnected = nodes.filter(n => !connectedIds.has(n.id));
  if (disconnected.length > 0 && nodes.length > 1) {
    warnings.push({ type: 'warning', message: `${disconnected.length} disconnected node(s) detected. They won't affect the strategy.` });
  }

  // Check for execution nodes without triggers
  execNodes.forEach(n => {
    const hasTrigger = connections.some(c => c.toNode === n.id && c.toPort === 'trigger');
    if (!hasTrigger) {
      warnings.push({ type: 'warning', message: `"${NODE_REGISTRY[n.type]?.label}" has no trigger input — it will execute on every tick.` });
    }
  });

  return {
    warnings,
    errors,
    isValid: errors.length === 0,
  };
};

// ─── Generate bot.py ───
const generateBotPy = (nodes, connections, strategyName) => {
  const nodeMap = {};
  nodes.forEach(n => { nodeMap[n.id] = n; });

  const sortedIds = topologicalSort(nodes, connections);
  const sortedNodes = sortedIds.map(id => nodeMap[id]).filter(Boolean);

  // Generate code blocks for each node
  const codeBlocks = [];
  sortedNodes.forEach(node => {
    const generator = nodeGenerators[node.type];
    if (generator) {
      const lines = generator(node, connections, nodeMap);
      codeBlocks.push(lines.join('\n'));
    } else {
      codeBlocks.push(`    # ⚠ Unknown node type: ${node.type}`);
    }
  });

  // Node blocks are written at 4-space depth; the tick loop body (while → try) sits at 16
  const strategyCode = codeBlocks
    .join('\n\n')
    .split('\n')
    .map(line => (line.trim() ? ' '.repeat(12) + line : line))
    .join('\n');

  // Determine the loop interval from DCA nodes if present
  const dcaNode = nodes.find(n => n.type === 'dca_accumulate');
  const intervalMap = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };
  const loopInterval = dcaNode ? (intervalMap[dcaNode.config.interval] || 60) : 1;

  return `#!/usr/bin/env python3
"""
${strategyName || 'Fydblock Strategy'}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Auto-generated by Fydblock Visual Bot Builder
Architecture based on the Fydblock Grid Trading Bot EA

⚠ DISCLAIMER: This bot trades real cryptocurrency.
   Always test with paper_trading mode first.
   Past performance does not guarantee future results.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
"""

import asyncio
import json
import logging
import os
import sys
from datetime import datetime

from dotenv import load_dotenv

# ─── Load Environment Variables ───
env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
load_dotenv(dotenv_path=env_path)

try:
    import ccxt.pro as ccxtpro
    import pandas as pd
    import ta
except ImportError as e:
    print(f"❌ Missing dependency: {e}")
    print("   Run: pip install -r requirements.txt")
    sys.exit(1)


# ─── Logging Setup ───
def setup_logging(log_level: str = "INFO"):
    logging.basicConfig(
        level=getattr(logging, log_level.upper(), logging.INFO),
        format="%(asctime)s │ %(levelname)-8s │ %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
        handlers=[
            logging.StreamHandler(),
            logging.FileHandler(f"bot_{datetime.now().strftime('%Y%m%d_%H%M%S')}.log"),
        ],
    )


# ─── Load Config ───
def load_config(config_path: str = "config.json") -> dict:
    config_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), config_path)
    with open(config_file) as f:
        return json.load(f)


# ─── Exchange Setup (matches Fydblock LiveExchangeService pattern) ───
def initialize_exchange(config: dict):
    exchange_name = config["exchange"]["name"].lower()
    api_key = os.getenv("EXCHANGE_API_KEY")
    secret_key = os.getenv("EXCHANGE_SECRET_KEY")
    password = os.getenv("EXCHANGE_PASSWORD")

    if not api_key or not secret_key:
        logging.error("❌ API Key or Secret missing. Set EXCHANGE_API_KEY and EXCHANGE_SECRET_KEY in .env")
        sys.exit(1)

    exchange_options = {
        "apiKey": api_key,
        "secret": secret_key,
        "enableRateLimit": True,
        "options": {
            "tradesLimit": 200,
            "ordersLimit": 200,
        },
    }

    if password:
        exchange_options["password"] = password

    # Binance-specific: detect spot vs futures
    if exchange_name == "binance":
        if ":" in config["pair"]:
            exchange_options["options"]["defaultType"] = "future"
        else:
            exchange_options["options"]["defaultType"] = "spot"

    exchange_class = getattr(ccxtpro, exchange_name, None)
    if not exchange_class:
        logging.error(f"❌ Unsupported exchange: {exchange_name}")
        sys.exit(1)

    exchange = exchange_class(exchange_options)

    # Enable sandbox/demo mode for paper trading
    trading_mode = config["exchange"].get("trading_mode", "paper_trading")
    if trading_mode == "paper_trading":
        if exchange_name == "binance":
            if hasattr(exchange, "enable_demo_trading"):
                exchange.enable_demo_trading(True)
            else:
                exchange.set_sandbox_mode(True)
        elif exchange_name == "bybit":
            if hasattr(exchange, "enable_demo_trading"):
                exchange.enable_demo_trading(True)
            else:
                exchange.set_sandbox_mode(True)
        elif exchange_name == "okx":
            exchange.set_sandbox_mode(True)
        else:
            exchange.set_sandbox_mode(True)
        logging.info(f"🧪 Paper Trading mode enabled for {exchange_name}")

    return exchange


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# STRATEGY LOGIC (Auto-generated from visual nodes)
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
async def run_strategy():
    """Main strategy loop — generated from Fydblock visual node graph."""
    CONFIG = load_config()
    setup_logging(CONFIG.get("logging", {}).get("log_level", "INFO"))

    exchange = initialize_exchange(CONFIG)
    DRY_RUN = CONFIG["exchange"].get("trading_mode") == "paper_trading"

    logging.info("━" * 50)
    logging.info(f"🚀 Starting: ${strategyName || 'Fydblock Strategy'}")
    logging.info(f"   Pair:     {CONFIG['pair']}")
    logging.info(f"   Exchange: {CONFIG['exchange']['name']}")
    logging.info(f"   Mode:     {'🧪 Paper Trading' if DRY_RUN else '🔴 LIVE TRADING'}")
    logging.info("━" * 50)

    tick_count = 0

    try:
        while True:
            try:
                tick_count += 1
                logging.debug(f"─── Tick #{tick_count} ───")

${strategyCode}

                await asyncio.sleep(${loopInterval})

            except Exception as e:
                logging.error(f"Strategy tick error: {e}", exc_info=True)
                await asyncio.sleep(5)

    except KeyboardInterrupt:
        logging.info("\\n⏹ Bot stopped by user (Ctrl+C)")

    finally:
        logging.info("Closing exchange connection...")
        try:
            await exchange.close()
        except Exception:
            pass
        logging.info("✅ Bot shutdown complete.")


# ─── Entry Point ───
if __name__ == "__main__":
    print("━" * 50)
    print("  Fydblock Visual Bot — Python Export")
    print("━" * 50)
    asyncio.run(run_strategy())
`;
};

// ─── Generate config.json ───
const generateConfigJson = (nodes, strategyName) => {
  // Find the primary price feed node for pair/exchange info
  const priceFeed = nodes.find(n => n.type === 'price_feed');
  const pair = priceFeed?.config?.pair || 'BTC/USDT';
  const exchange = priceFeed?.config?.exchange?.toLowerCase() || 'binance';

  // Collect indicator configs
  const indicators = {};
  nodes.forEach(n => {
    const def = NODE_REGISTRY[n.type];
    if (def && ['rsi', 'moving_avg', 'macd', 'bollinger'].includes(n.type)) {
      indicators[n.type] = { ...n.config };
    }
  });

  // Collect risk management
  const riskManagement = {};
  const stopLoss = nodes.find(n => n.type === 'stop_loss');
  if (stopLoss) {
    riskManagement.stop_loss = {
      enabled: true,
      percentage: stopLoss.config.percentage || 5,
    };
  }

  const config = {
    exchange: {
      name: exchange,
      trading_fee: 0.001,
      trading_mode: 'paper_trading',
    },
    pair: pair,
    strategy: {
      name: strategyName || 'Untitled Strategy',
      timeframe: '1m',
      indicators,
      risk_management: riskManagement,
    },
    logging: {
      log_level: 'INFO',
      log_to_file: true,
    },
  };

  return JSON.stringify(config, null, 2);
};

// ─── Generate .env ───
const generateEnvFile = () => {
  return `# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# Fydblock Bot — Environment Variables
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# ⚠ NEVER commit this file to version control!

# Exchange API Credentials
EXCHANGE_API_KEY=YOUR_API_KEY_HERE
EXCHANGE_SECRET_KEY=YOUR_SECRET_KEY_HERE

# Optional: Required for OKX, KuCoin
# EXCHANGE_PASSWORD=YOUR_PASSPHRASE_HERE
`;
};

// ─── Generate requirements.txt ───
const generateRequirementsTxt = () => {
  return `# Fydblock Bot Dependencies
ccxt>=4.4.0
pandas>=2.2.0
ta>=0.11.0
python-dotenv>=1.0.0
numpy>=2.0.0
`;
};

// ─── Main Export Function ───
export const generateFydPayload = (nodes, connections, strategyName) => {
  const validation = validateGraph(nodes, connections);

  // Generate the internal components
  const pythonCode = generateBotPy(nodes, connections, strategyName);
  const configJson = JSON.parse(generateConfigJson(nodes, strategyName));

  // Construct the unencrypted JSON payload
  const rawPayload = {
    metadata: {
      name: strategyName || 'Untitled Strategy',
      version: '1.0.0',
      exported_at: new Date().toISOString(),
      type: 'visual_bot_strategy'
    },
    graph: {
      nodes,
      connections
    },
    config: configJson,
    code: pythonCode // Embedded Python code for the execution engine
  };

  // Stringify the payload
  const payloadString = JSON.stringify(rawPayload, null, 2);

  // Encrypt the payload to create the .fyd file content
  const encryptedFyd = CryptoJS.AES.encrypt(payloadString, FYDBLOCK_SECRET_KEY).toString();

  return {
    rawPayload, // For saving to the live backend database (unencrypted)
    encryptedFyd, // For downloading as .fyd file (encrypted)
    validation,
  };
};
