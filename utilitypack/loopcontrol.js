/*
 * 实用积木合集 —— TurboWarp 扩展（必须「非沙盒」加载）
 *
 * 分类：
 *   ① 循环控制：重复 N 次 / 重复直到 / 步长循环 / 无限循环 / 遍历列表
 *             终止循环 / 继续循环 / 可继续？ / 循环应终止？ / 重置循环
 *             关闭·开启编译器 / 当前循环次数 / 当前循环值
 *   ② 数学运算：限制范围 / 真取模 / 映射 / 符号 / 次幂 / 随机(步长) / 角度↔弧度
 *   ③ 文本工具：替换子串 / 去空白 / 大小写 / 反转 / 重复 / 左填充
 *   ④ 逻辑流程：三目(如果…否则) / 为空？
 *
 * 重要说明（架构限制，务必先看）：
 *   TurboWarp 默认开启 JIT 编译器，会把自带的 重复执行/重复 N 次/重复直到/重复当
 *   直接编译成原生 JS 的 while 循环，运行时不经过积木函数表。因此：
 *     —— 在【默认编译模式】下，把「终止循环/继续循环」直接塞进自带循环【做不到】，
 *        这是 TurboWarp 对所有第三方扩展的固有限制。
 *
 *   自带循环要支持 break/continue，只有两条可行路（任选其一）：
 *     A.【编译模式也能用，无性能损失】把自带循环改写成：
 *         重复执行直到 <循环应终止？>     ← 内置积木 + 我们的探针，break 即生效
 *        continue 则用「如果 <可继续？> 那么」包裹主体（需关闭编译器才有逐轮重置）。
 *     B.【真正无缝拖放】先点「关闭编译器（启用无缝循环）」，再直接把
 *        「终止循环/继续循环」塞进自带循环即可（解释器模式，monkey-patch 生效）。
 *          —— 代价：项目失去 TurboWarp 加速，会变慢。
 *
 *   · 自定义循环积木（重复 N 次 / 直到 / 步长 / 无限 / 遍历列表）始终无缝 break/continue，嵌套正确。
 *   · 混合嵌套的 break 层级可能有偏差，复杂嵌套请统一用自定义循环积木。
 *
 * 必须由「非沙盒」加载（勾选 Run extension without sandbox）。
 */
(function (Scratch) {
  'use strict';

  if (!Scratch.extensions.unsandboxed) {
    throw new Error('实用积木合集必须在非沙盒模式下运行（加载时勾选 “Run extension without sandbox”）');
  }

  const vm = Scratch.vm;
  const runtime = vm && vm.runtime;

  class UtilityPack {
    constructor() {
      this._fallbackStack = [];
      this._patched = false;
    }

    // 找到真正存放内置 block 函数的表对象（不同 TurboWarp 版本可能叫 _primitives / _blockFunctions）
    _findPrimitiveTable() {
      if (!runtime) return null;
      if (runtime._primitives && typeof runtime._primitives['control_repeat'] === 'function') {
        return runtime._primitives;
      }
      if (runtime._blockFunctions && typeof runtime._blockFunctions['control_repeat'] === 'function') {
        return runtime._blockFunctions;
      }
      if (typeof runtime.getOpcodeFunction === 'function' &&
          typeof runtime.setBlockFunction === 'function' &&
          typeof runtime.getOpcodeFunction('control_repeat') === 'function') {
        return runtime; // 特例：用 setBlockFunction 写入
      }
      return null;
    }

    // —— 拦截内置循环，让「终止循环 / 继续循环」对自带循环也生效（解释器/关闭编译器时）——
    _ensurePatch() {
      if (this._patched) return;
      const table = this._findPrimitiveTable();
      if (!table) return; // 找不到则跳过（自定义循环 + 探针仍完全可用，不报错）
      this._patched = true;
      const targets = ['control_repeat', 'control_repeat_until', 'control_while', 'control_forever'];
      for (const op of targets) {
        let orig;
        if (table === runtime) {
          orig = runtime.getOpcodeFunction(op);
        } else {
          orig = table[op];
        }
        if (typeof orig !== 'function') continue;
        const wrapped = function (args, util) {
          const thread = util && util.thread;
          if (thread) {
            if (thread._lc_break) {       // 请求终止 -> 结束该自带循环
              thread._lc_break = false;
              return;
            }
            thread._lc_cont = false;       // 新一轮开始：恢复可继续
            if (typeof thread._lc_index !== 'number') thread._lc_index = 0;
            thread._lc_index += 1;         // 维护迭代计数（供报告器；单层时准确）
          }
          return orig.call(this, args, util);
        };
        if (table === runtime) {
          runtime.setBlockFunction(op, wrapped);
        } else {
          table[op] = wrapped;
        }
      }
    }

    getInfo() {
      this._ensurePatch(); // 尝试安装拦截（失败也不抛错，扩展照常加载）
      return {
        id: 'utilitypack',
        name: '实用积木合集',
        color1: '#4C97FF',
        color2: '#3B82E6',
        color3: '#2C6FD6',
        docsURI: 'https://docs.turbowarp.org/development/extensions/',
        blocks: [
          // ===== ① 循环控制（LOOP / C 形，无缝 break/continue）=====
          {
            opcode: 'repeatTimes',
            text: '重复 [TIMES] 次',
            blockType: Scratch.BlockType.LOOP,
            arguments: {
              TIMES: { type: Scratch.ArgumentType.NUMBER, defaultValue: 10 }
            }
          },
          {
            opcode: 'repeatUntil',
            text: '重复执行直到 <CONDITION>',
            blockType: Scratch.BlockType.LOOP,
            arguments: {
              CONDITION: { type: Scratch.ArgumentType.BOOLEAN }
            }
          },
          {
            opcode: 'forLoop',
            text: '从 [FROM] 到 [TO] 步长 [STEP] 重复',
            blockType: Scratch.BlockType.LOOP,
            arguments: {
              FROM: { type: Scratch.ArgumentType.NUMBER, defaultValue: 1 },
              TO: { type: Scratch.ArgumentType.NUMBER, defaultValue: 10 },
              STEP: { type: Scratch.ArgumentType.NUMBER, defaultValue: 1 }
            }
          },
          {
            opcode: 'foreverLoop',
            text: '无限重复执行',
            blockType: Scratch.BlockType.LOOP,
            isTerminal: true
          },
          {
            opcode: 'forEachList',
            text: '遍历列表 [LIST]',
            blockType: Scratch.BlockType.LOOP,
            arguments: {
              LIST: { type: Scratch.ArgumentType.LIST }
            }
          },

          '---',

          // —— 循环控制命令 ——
          { opcode: 'breakLoop',    text: '终止循环',         blockType: Scratch.BlockType.COMMAND },
          { opcode: 'continueLoop', text: '继续循环',         blockType: Scratch.BlockType.COMMAND },

          '---',

          // —— 探针 / 工具 ——
          { opcode: 'canContinue',  text: '可继续？',          blockType: Scratch.BlockType.BOOLEAN },
          { opcode: 'shouldStop',   text: '循环应终止？',      blockType: Scratch.BlockType.BOOLEAN },
          { opcode: 'resetLoop',    text: '重置循环',          blockType: Scratch.BlockType.COMMAND },
          { opcode: 'disableCompiler', text: '关闭编译器（启用无缝循环）', blockType: Scratch.BlockType.COMMAND },
          { opcode: 'enableCompiler',  text: '开启编译器（恢复加速）',     blockType: Scratch.BlockType.COMMAND },

          '---',

          // —— 循环报告 ——
          { opcode: 'loopIndex',    text: '当前循环次数',      blockType: Scratch.BlockType.REPORTER },
          { opcode: 'loopValue',    text: '当前循环值/项',     blockType: Scratch.BlockType.REPORTER },

          // ===== ② 数学运算 =====
          '---',
          {
            opcode: 'clamp',
            text: '限制 [V] 在 [MIN] 到 [MAX]',
            blockType: Scratch.BlockType.REPORTER,
            arguments: {
              V: { type: Scratch.ArgumentType.NUMBER, defaultValue: 5 },
              MIN: { type: Scratch.ArgumentType.NUMBER, defaultValue: 0 },
              MAX: { type: Scratch.ArgumentType.NUMBER, defaultValue: 10 }
            }
          },
          {
            opcode: 'trueMod',
            text: '[A] 真取模 [B]',
            blockType: Scratch.BlockType.REPORTER,
            arguments: {
              A: { type: Scratch.ArgumentType.NUMBER, defaultValue: -3 },
              B: { type: Scratch.ArgumentType.NUMBER, defaultValue: 5 }
            }
          },
          {
            opcode: 'mapRange',
            text: '映射 [V] 从 [INMIN]~[INMAX] 到 [OUTMIN]~[OUTMAX]',
            blockType: Scratch.BlockType.REPORTER,
            arguments: {
              V: { type: Scratch.ArgumentType.NUMBER, defaultValue: 5 },
              INMIN: { type: Scratch.ArgumentType.NUMBER, defaultValue: 0 },
              INMAX: { type: Scratch.ArgumentType.NUMBER, defaultValue: 100 },
              OUTMIN: { type: Scratch.ArgumentType.NUMBER, defaultValue: 0 },
              OUTMAX: { type: Scratch.ArgumentType.NUMBER, defaultValue: 1 }
            }
          },
          {
            opcode: 'sign',
            text: '[V] 的符号',
            blockType: Scratch.BlockType.REPORTER,
            arguments: { V: { type: Scratch.ArgumentType.NUMBER, defaultValue: -7 } }
          },
          {
            opcode: 'pow',
            text: '[BASE] 的 [EXP] 次幂',
            blockType: Scratch.BlockType.REPORTER,
            arguments: {
              BASE: { type: Scratch.ArgumentType.NUMBER, defaultValue: 2 },
              EXP: { type: Scratch.ArgumentType.NUMBER, defaultValue: 10 }
            }
          },
          {
            opcode: 'randomStep',
            text: '随机 [MIN]~[MAX] 步长 [STEP]',
            blockType: Scratch.BlockType.REPORTER,
            arguments: {
              MIN: { type: Scratch.ArgumentType.NUMBER, defaultValue: 0 },
              MAX: { type: Scratch.ArgumentType.NUMBER, defaultValue: 10 },
              STEP: { type: Scratch.ArgumentType.NUMBER, defaultValue: 2 }
            }
          },
          {
            opcode: 'toRad',
            text: '[DEG] 度转弧度',
            blockType: Scratch.BlockType.REPORTER,
            arguments: { DEG: { type: Scratch.ArgumentType.NUMBER, defaultValue: 180 } }
          },
          {
            opcode: 'toDeg',
            text: '[RAD] 弧度转度',
            blockType: Scratch.BlockType.REPORTER,
            arguments: { RAD: { type: Scratch.ArgumentType.NUMBER, defaultValue: 3.14159 } }
          },

          // ===== ③ 文本工具 =====
          '---',
          {
            opcode: 'replaceText',
            text: '把 [TEXT] 中 [OLD] 替换为 [NEW]',
            blockType: Scratch.BlockType.REPORTER,
            arguments: {
              TEXT: { type: Scratch.ArgumentType.STRING, defaultValue: 'hello world' },
              OLD: { type: Scratch.ArgumentType.STRING, defaultValue: 'world' },
              NEW: { type: Scratch.ArgumentType.STRING, defaultValue: 'there' }
            }
          },
          {
            opcode: 'trimText',
            text: '去除 [TEXT] 首尾空白',
            blockType: Scratch.BlockType.REPORTER,
            arguments: { TEXT: { type: Scratch.ArgumentType.STRING, defaultValue: '  hi  ' } }
          },
          {
            opcode: 'upperText',
            text: '[TEXT] 转大写',
            blockType: Scratch.BlockType.REPORTER,
            arguments: { TEXT: { type: Scratch.ArgumentType.STRING, defaultValue: 'abc' } }
          },
          {
            opcode: 'lowerText',
            text: '[TEXT] 转小写',
            blockType: Scratch.BlockType.REPORTER,
            arguments: { TEXT: { type: Scratch.ArgumentType.STRING, defaultValue: 'ABC' } }
          },
          {
            opcode: 'reverseText',
            text: '反转 [TEXT]',
            blockType: Scratch.BlockType.REPORTER,
            arguments: { TEXT: { type: Scratch.ArgumentType.STRING, defaultValue: 'abc' } }
          },
          {
            opcode: 'repeatText',
            text: '重复 [TEXT] [N] 次',
            blockType: Scratch.BlockType.REPORTER,
            arguments: {
              TEXT: { type: Scratch.ArgumentType.STRING, defaultValue: 'ab' },
              N: { type: Scratch.ArgumentType.NUMBER, defaultValue: 3 }
            }
          },
          {
            opcode: 'padText',
            text: '左侧填充 [TEXT] 到 [N] 位用 [CHAR]',
            blockType: Scratch.BlockType.REPORTER,
            arguments: {
              TEXT: { type: Scratch.ArgumentType.STRING, defaultValue: '42' },
              N: { type: Scratch.ArgumentType.NUMBER, defaultValue: 5 },
              CHAR: { type: Scratch.ArgumentType.STRING, defaultValue: '0' }
            }
          },

          // ===== ④ 逻辑流程 =====
          '---',
          {
            opcode: 'ternary',
            text: '<CONDITION> ? [A] : [B]',
            blockType: Scratch.BlockType.REPORTER,
            arguments: {
              CONDITION: { type: Scratch.ArgumentType.BOOLEAN },
              A: { type: Scratch.ArgumentType.STRING, defaultValue: '是' },
              B: { type: Scratch.ArgumentType.STRING, defaultValue: '否' }
            }
          },
          {
            opcode: 'isEmpty',
            text: '[V] 为空？',
            blockType: Scratch.BlockType.BOOLEAN,
            arguments: { V: { type: Scratch.ArgumentType.STRING, defaultValue: '' } }
          }
        ]
      };
    }

    // —— 循环栈（优先 util.thread，每脚本独立；否则回退全局栈）——
    _stack(util) {
      const thread = util && util.thread;
      if (thread) {
        if (!thread._loopControlStack) thread._loopControlStack = [];
        return thread._loopControlStack;
      }
      return this._fallbackStack;
    }

    _top(util) {
      const stack = this._stack(util);
      return stack[stack.length - 1];
    }

    _pop(stack, ctx, util) {
      if (stack[stack.length - 1] === ctx) stack.pop();
      if (util && util.thread) util.thread._lc_break = false;
    }

    // —— 重复 N 次 ——
    repeatTimes(args, util) {
      const stack = this._stack(util);
      if (typeof util.stackFrame.ctx === 'undefined') {
        const times = Math.max(0, Math.round(Scratch.Cast.toNumber(args.TIMES) || 0));
        const ctx = { type: 'times', max: times, i: 0, brk: false, cont: false, value: 0 };
        stack.push(ctx);
        util.stackFrame.ctx = ctx;
      }
      const ctx = util.stackFrame.ctx;
      if (ctx.brk) { this._pop(stack, ctx, util); return; }
      if (ctx.i >= ctx.max) { this._pop(stack, ctx, util); return; }
      ctx.i++;
      ctx.value = ctx.i;
      ctx.cont = false;
      util.startBranch(1, true);
    }

    // —— 重复执行直到 <条件> 为真 ——
    repeatUntil(args, util) {
      const stack = this._stack(util);
      if (typeof util.stackFrame.ctx === 'undefined') {
        const ctx = { type: 'until', i: 0, brk: false, cont: false, value: 0 };
        stack.push(ctx);
        util.stackFrame.ctx = ctx;
      }
      const ctx = util.stackFrame.ctx;
      if (ctx.brk) { this._pop(stack, ctx, util); return; }
      if (args.CONDITION) { this._pop(stack, ctx, util); return; }
      ctx.i++;
      ctx.value = ctx.i;
      ctx.cont = false;
      util.startBranch(1, true);
    }

    // —— 步长循环：从 FROM 到 TO，每次 +STEP（自动判断方向，STEP=0 时只跑一轮防止死循环）——
    forLoop(args, util) {
      const stack = this._stack(util);
      if (typeof util.stackFrame.ctx === 'undefined') {
        const start = Scratch.Cast.toNumber(args.FROM);
        const end = Scratch.Cast.toNumber(args.TO);
        let step = Scratch.Cast.toNumber(args.STEP);
        if (step === 0) step = 1;
        const ctx = { type: 'for', end: end, step: step, value: start, i: 0, brk: false, cont: false };
        stack.push(ctx);
        util.stackFrame.ctx = ctx;
      }
      const ctx = util.stackFrame.ctx;
      if (ctx.brk) { this._pop(stack, ctx, util); return; }
      if (ctx.i > 0) ctx.value += ctx.step;
      if (!this._forInRange(ctx)) { this._pop(stack, ctx, util); return; }
      ctx.i++;
      ctx.cont = false;
      util.startBranch(1, true);
    }

    _forInRange(ctx) {
      if (ctx.step > 0) return ctx.value <= ctx.end;
      if (ctx.step < 0) return ctx.value >= ctx.end;
      return false;
    }

    // —— 无限循环 ——
    foreverLoop(args, util) {
      const stack = this._stack(util);
      if (typeof util.stackFrame.ctx === 'undefined') {
        const ctx = { type: 'forever', i: 0, brk: false, cont: false, value: 0 };
        stack.push(ctx);
        util.stackFrame.ctx = ctx;
      }
      const ctx = util.stackFrame.ctx;
      if (ctx.brk) { this._pop(stack, ctx, util); return; }
      ctx.i++;
      ctx.value = ctx.i;
      ctx.cont = false;
      util.startBranch(1, true);
    }

    // —— 遍历列表（LIST 参数直接拿到数组）——
    forEachList(args, util) {
      const stack = this._stack(util);
      if (typeof util.stackFrame.ctx === 'undefined') {
        const items = Array.isArray(args.LIST) ? args.LIST.slice() : [];
        const ctx = { type: 'each', items: items, i: 0, brk: false, cont: false, value: items[0] };
        stack.push(ctx);
        util.stackFrame.ctx = ctx;
      }
      const ctx = util.stackFrame.ctx;
      if (ctx.brk) { this._pop(stack, ctx, util); return; }
      if (ctx.i >= ctx.items.length) { this._pop(stack, ctx, util); return; }
      ctx.i++;
      ctx.value = ctx.items[ctx.i - 1];
      ctx.cont = false;
      util.startBranch(1, true);
    }

    // —— 终止循环：本轮结束后跳出最内层循环（break）——
    breakLoop(args, util) {
      this._ensurePatch();
      const stack = this._stack(util);
      const ctx = stack[stack.length - 1];
      if (ctx) ctx.brk = true;
      const thread = util.thread;
      if (thread) thread._lc_break = true;
    }

    // —— 继续循环：标记本轮“不可继续”（continue，需配合 <可继续？>）——
    continueLoop(args, util) {
      this._ensurePatch();
      const stack = this._stack(util);
      const ctx = stack[stack.length - 1];
      if (ctx) ctx.cont = true;
      const thread = util.thread;
      if (thread) thread._lc_cont = true;
    }

    // —— 可继续？：本轮尚未执行“继续循环”时为 true ——
    canContinue(args, util) {
      const stack = this._stack(util);
      const ctx = stack[stack.length - 1];
      if (ctx) return !ctx.cont;
      const thread = util.thread;
      return thread ? !thread._lc_cont : true;
    }

    // —— 循环应终止？：用户请求过终止时为 true（给自带「重复执行直到 <循环应终止？>」用）——
    shouldStop(args, util) {
      const thread = util.thread;
      if (!thread) return false;
      if (thread._lc_break) {
        thread._lc_break = false;
        return true;
      }
      return false;
    }

    // —— 重置循环：清除当前脚本的 break/continue 残留标志 ——
    resetLoop(args, util) {
      const thread = util.thread;
      if (!thread) return;
      thread._lc_break = false;
      thread._lc_cont = false;
    }

    // —— 关闭/开启编译器 ——
    _setCompiler(enabled) {
      if (!vm) return;
      try {
        if (typeof vm.setCompilerOptions === 'function') {
          vm.setCompilerOptions({ enabled: enabled });
          return;
        }
        if (runtime && typeof runtime.setCompilerOptions === 'function') {
          runtime.setCompilerOptions({ enabled: enabled });
        }
      } catch (e) { /* 忽略 */ }
    }

    _invalidateCompilerCache() {
      if (!runtime) return;
      try {
        if (runtime.compiler && runtime.compiler._compiled) runtime.compiler._compiled = {};
      } catch (e) { /* 忽略 */ }
      try {
        if (runtime._compiledScripts) runtime._compiledScripts = {};
      } catch (e) { /* 忽略 */ }
      try {
        if (typeof runtime.emitWorkspaceUpdate === 'function') runtime.emitWorkspaceUpdate();
      } catch (e) { /* 忽略 */ }
    }

    disableCompiler() {
      this._ensurePatch();
      this._setCompiler(false);
      this._invalidateCompilerCache();
    }

    enableCompiler() {
      this._setCompiler(true);
      this._invalidateCompilerCache();
    }

    // —— 当前循环次数 / 值 ——
    loopIndex(args, util) {
      const stack = this._stack(util);
      const ctx = stack[stack.length - 1];
      if (ctx) return ctx.i;
      const thread = util.thread;
      return thread && typeof thread._lc_index === 'number' ? thread._lc_index : 0;
    }

    loopValue(args, util) {
      const stack = this._stack(util);
      const ctx = stack[stack.length - 1];
      if (ctx) return ctx.value;
      const thread = util.thread;
      return thread && typeof thread._lc_index === 'number' ? thread._lc_index : 0;
    }

    // ================= ② 数学运算 =================
    clamp(args) {
      const v = Scratch.Cast.toNumber(args.V);
      const a = Scratch.Cast.toNumber(args.MIN);
      const b = Scratch.Cast.toNumber(args.MAX);
      const lo = Math.min(a, b), hi = Math.max(a, b);
      return Math.min(Math.max(v, lo), hi);
    }

    trueMod(args) {
      const a = Scratch.Cast.toNumber(args.A);
      const b = Scratch.Cast.toNumber(args.B);
      if (b === 0) return 0;
      return a - b * Math.floor(a / b); // 欧几里得取模，结果符号同除数、范围 (-|b|, |b|)
    }

    mapRange(args) {
      const v = Scratch.Cast.toNumber(args.V);
      const inMin = Scratch.Cast.toNumber(args.INMIN);
      const inMax = Scratch.Cast.toNumber(args.INMAX);
      const outMin = Scratch.Cast.toNumber(args.OUTMIN);
      const outMax = Scratch.Cast.toNumber(args.OUTMAX);
      if (inMax === inMin) return outMin;
      return (v - inMin) * (outMax - outMin) / (inMax - inMin) + outMin;
    }

    sign(args) {
      return Math.sign(Scratch.Cast.toNumber(args.V));
    }

    pow(args) {
      return Math.pow(Scratch.Cast.toNumber(args.BASE), Scratch.Cast.toNumber(args.EXP));
    }

    randomStep(args) {
      const min = Scratch.Cast.toNumber(args.MIN);
      const max = Scratch.Cast.toNumber(args.MAX);
      const step = Scratch.Cast.toNumber(args.STEP);
      if (step === 0) return min;
      const lo = Math.min(min, max), hi = Math.max(min, max);
      const s = Math.abs(step);
      const n = Math.floor(Math.random() * ((hi - lo) / s + 1));
      return lo + n * s;
    }

    toRad(args) {
      return Scratch.Cast.toNumber(args.DEG) * Math.PI / 180;
    }

    toDeg(args) {
      return Scratch.Cast.toNumber(args.RAD) * 180 / Math.PI;
    }

    // ================= ③ 文本工具 =================
    replaceText(args) {
      return String(args.TEXT).split(String(args.OLD)).join(String(args.NEW));
    }

    trimText(args) {
      return String(args.TEXT).trim();
    }

    upperText(args) {
      return String(args.TEXT).toUpperCase();
    }

    lowerText(args) {
      return String(args.TEXT).toLowerCase();
    }

    reverseText(args) {
      return String(args.TEXT).split('').reverse().join('');
    }

    repeatText(args) {
      const n = Math.max(0, Math.floor(Scratch.Cast.toNumber(args.N)));
      return String(args.TEXT).repeat(n);
    }

    padText(args) {
      let text = String(args.TEXT);
      const n = Math.max(0, Math.floor(Scratch.Cast.toNumber(args.N)));
      const ch = String(args.CHAR) || ' ';
      const fill = ch.charAt(0);
      while (text.length < n) text = fill + text;
      return text;
    }

    // ================= ④ 逻辑流程 =================
    ternary(args) {
      return args.CONDITION ? args.A : args.B;
    }

    isEmpty(args) {
      const v = args.V;
      if (v === null || v === undefined) return true;
      if (v === '') return true;
      if (Array.isArray(v) && v.length === 0) return true;
      return false;
    }
  }

  const ext = new UtilityPack();
  ext._ensurePatch();

  Scratch.extensions.register(ext);
})(Scratch);
