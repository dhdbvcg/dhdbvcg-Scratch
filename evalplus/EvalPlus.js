// 名称：Eval Plus
// 作者：Mistium
// 描述：更好地执行 JS（外加一些 DOM 操作）

// 许可证：MPL-2.0（Mozilla 公共许可证 2.0）
// 本源代码受 Mozilla 公共许可证 2.0 条款约束，
// 如果本文件未随附 MPL 副本，
// 你可以从 https://mozilla.org/MPL/2.0/ 获取。

(function (Scratch) {

    if (!Scratch.extensions.unsandboxed) {
        throw new Error("EvalPlus 必须在非沙盒模式下运行。");
    }

    const cast = Scratch.Cast;

    class EvalPlus {
        constructor() {
            this.enabled = true; // 默认启用 Eval
            this.tags = {};
        }

        getInfo() {
            return {
                id: 'MistiumEval',
                name: 'EvalPlus 汉化版',
                color1: '#795595',
                docsURI: 'http://114.55.64.11/EvalPlus-%E5%B8%AE%E5%8A%A9.html',
                blocks: [
                    // 无限制求值积木
                    {
                        opcode: 'cmdBlock',
                        blockType: Scratch.BlockType.COMMAND,
                        text: '执行 [CODE]',
                        arguments: {
                            CODE: { type: Scratch.ArgumentType.STRING, defaultValue: 'alert(\'Hello :D\')' }
                        },
                        disabled: !this.enabled // 若 Eval 被禁用则禁用本积木
                    },
                    {
                        opcode: 'boolBlock',
                        blockType: Scratch.BlockType.BOOLEAN,
                        text: '执行 [CODE]',
                        arguments: {
                            CODE: { type: Scratch.ArgumentType.STRING, defaultValue: '' }
                        },
                        disabled: !this.enabled
                    },
                    {
                        opcode: 'reporterBlock',
                        blockType: Scratch.BlockType.REPORTER,
                        text: '执行 [CODE]',
                        arguments: {
                            CODE: { type: Scratch.ArgumentType.STRING, defaultValue: '' }
                        },
                        disabled: !this.enabled
                    },
                    {
                        opcode: 'capturedReporter',
                        blockType: Scratch.BlockType.REPORTER,
                        text: '执行 [CODE] 并获取控制台输出',
                        arguments: {
                            CODE: { type: Scratch.ArgumentType.STRING, defaultValue: '' }
                        },
                    },
                    "---",
                    {
                        blockType: Scratch.BlockType.LABEL,
                        text: '字符过滤的求值'
                    },
                    // 受限求值积木
                    {
                        opcode: 'restrictedCmdBlock',
                        blockType: Scratch.BlockType.COMMAND,
                        text: '过滤执行 [CODE]',
                        arguments: {
                            CODE: { type: Scratch.ArgumentType.STRING, defaultValue: 'alert(\'Hello :D\')' }
                        },
                        disabled: !this.enabled // 若 Eval 被禁用则禁用本积木
                    },
                    {
                        opcode: 'restrictedBoolBlock',
                        blockType: Scratch.BlockType.BOOLEAN,
                        text: '过滤执行 [CODE]',
                        arguments: {
                            CODE: { type: Scratch.ArgumentType.STRING, defaultValue: '' }
                        },
                        disabled: !this.enabled
                    },
                    {
                        opcode: 'restrictedReporterBlock',
                        blockType: Scratch.BlockType.REPORTER,
                        text: '过滤执行 [CODE]',
                        arguments: {
                            CODE: { type: Scratch.ArgumentType.STRING, defaultValue: '' }
                        },
                        disabled: !this.enabled
                    },
                    "---",
                    {
                        blockType: Scratch.BlockType.LABEL,
                        text: '开关求值'
                    },
                    // 开关
                    {
                        opcode: 'enableEval',
                        blockType: Scratch.BlockType.COMMAND,
                        text: '启用求值',
                        func: 'enableEval'
                    },
                    {
                        opcode: 'disableEval',
                        blockType: Scratch.BlockType.COMMAND,
                        text: '禁用求值',
                        func: 'disableEval'
                    },
                    "---",
                    {
                        blockType: Scratch.BlockType.LABEL,
                        text: 'DOM 操作'
                    },
                    {
                        opcode: 'getElementbyID',
                        blockType: Scratch.BlockType.REPORTER,
                        text: '按 ID [ID] 获取元素',
                        arguments: {
                            ID: {
                                type: Scratch.ArgumentType.STRING,
                                defaultValue: 'elementID'
                            }
                        }
                    },
                    {
                        opcode: 'listTags',
                        blockType: Scratch.BlockType.REPORTER,
                        text: '列出所有类型为 [TYPE] 的标签',
                        arguments: {
                            TYPE: {
                                type: Scratch.ArgumentType.STRING,
                                defaultValue: 'script'
                            }
                        }
                    },
                    "---",
                    {
                        blockType: Scratch.BlockType.LABEL,
                        text: '脚本标签'
                    },
                    {
                        opcode: 'addScriptTag',
                        blockType: Scratch.BlockType.COMMAND,
                        text: '添加 ID 为 [ID] 的脚本标签',
                        arguments: {
                            ID: {
                                type: Scratch.ArgumentType.STRING,
                                defaultValue: 'scriptID'
                            }
                        }
                    },
                    {
                        opcode: 'addScriptTagSrc',
                        blockType: Scratch.BlockType.COMMAND,
                        text: '添加 ID 为 [ID] 且来源为 [SRC] 的脚本标签',
                        arguments: {
                            ID: {
                                type: Scratch.ArgumentType.STRING,
                                defaultValue: 'scriptID'
                            },
                            SRC: {
                                type: Scratch.ArgumentType.STRING,
                                defaultValue: 'https://example.com/script.js'
                            }
                        }
                    },
                    {
                        opcode: 'deleteScriptTag',
                        blockType: Scratch.BlockType.COMMAND,
                        text: '删除 ID 为 [ID] 的脚本标签',
                        arguments: {
                            ID: {
                                type: Scratch.ArgumentType.STRING,
                                defaultValue: 'scriptID'
                            }
                        }
                    },
                    {
                        opcode: 'setScriptInTag',
                        blockType: Scratch.BlockType.COMMAND,
                        text: '将脚本标签 [ID] 中的脚本设为 [SCRIPT]',
                        arguments: {
                            ID: {
                                type: Scratch.ArgumentType.STRING,
                                defaultValue: 'scriptID'
                            },
                            SCRIPT: {
                                type: Scratch.ArgumentType.STRING,
                                defaultValue: 'console.log("Hello World");'
                            }
                        }
                    },
                    {
                        opcode: 'refreshScriptTag',
                        blockType: Scratch.BlockType.COMMAND,
                        text: '刷新 ID 为 [ID] 的脚本标签',
                        arguments: {
                            ID: {
                                type: Scratch.ArgumentType.STRING,
                                defaultValue: 'scriptID'
                            }
                        }
                    },
                    "---",
                    {
                        blockType: Scratch.BlockType.LABEL,
                        text: 'CSS 样式'
                    },
                    {
                        opcode: 'addStyleTag',
                        blockType: Scratch.BlockType.COMMAND,
                        text: '添加 ID 为 [ID] 且样式为 [STYLE] 的样式标签',
                        arguments: {
                            ID: {
                                type: Scratch.ArgumentType.STRING,
                                defaultValue: 'styleID'
                            },
                            STYLE: {
                                type: Scratch.ArgumentType.STRING,
                                defaultValue: 'body { background-color: red; }'
                            }
                        }
                    },
                    {
                        opcode: 'addStyleTagWithSrc',
                        blockType: Scratch.BlockType.COMMAND,
                        text: '添加 ID 为 [ID] 且来源为 [SRC] 的样式标签',
                        arguments: {
                            ID: {
                                type: Scratch.ArgumentType.STRING,
                                defaultValue: 'styleID'
                            },
                            SRC: {
                                type: Scratch.ArgumentType.STRING,
                                defaultValue: 'https://example.com/style.css'
                            }
                        }
                    },
                    {
                        opcode: 'deleteStyleTag',
                        blockType: Scratch.BlockType.COMMAND,
                        text: '删除 ID 为 [ID] 的样式标签',
                        arguments: {
                            ID: {
                                type: Scratch.ArgumentType.STRING,
                                defaultValue: 'styleID'
                            }
                        }
                    },
                    {
                        opcode: 'viewAllScriptTags',
                        blockType: Scratch.BlockType.REPORTER,
                        text: '列出所有脚本标签',
                        hidden: true
                    },
                ]
            };
        }

        cmdBlock({ CODE }) {
            CODE = cast.toString(CODE);
            try {
                if (!this.enabled) return;
                eval(CODE);
            } catch (error) {
                console.error("错误：", error);
            }
        }

        boolBlock({ CODE }) {
            CODE = cast.toString(CODE);
            try {
                if (!this.enabled) return false;
                return eval(CODE);
            } catch (error) {
                console.error("错误：", error);
                return false;
            }
        }

        reporterBlock({ CODE }) {
            CODE = cast.toString(CODE);
            try {
                if (!this.enabled) return "";
                return eval(CODE);
            } catch (error) {
                console.error("错误：", error);
                return "";
            }
        }

        capturedReporter({ CODE }) {
            CODE = cast.toString(CODE);
            try {
                if (!this.enabled) return "";
                this.consoleOutput = [];
                const self = this;
                const originalLog = console.log;
                
                try {
                    console.log = function (...args) {
                        self.consoleOutput.push(args.join(' '));
                    };
                    eval(CODE);
                } finally {
                    console.log = originalLog;
                }

                return this.consoleOutput.join('\n');
            } catch (error) {
                console.error("错误：", error);
                return "";
            }
        }

        restrictedCmdBlock({ CODE }) {
            CODE = cast.toString(CODE);
            try {
                if (!this.enabled) return;
                // 这只是一个便捷过滤器，并非安全边界。
                if (!/^[a-zA-Z0-9\s()\[\]{};.,\-+=*\/%]*$/.test(CODE)) {
                    throw new Error("检测到非法字符。");
                }
                eval(CODE);
            } catch (error) {
                console.error("错误：", error);
            }
        }

        restrictedBoolBlock({ CODE }) {
            CODE = cast.toString(CODE);
            try {
                if (!this.enabled) return false;
                if (!/^[a-zA-Z0-9\s()\[\]{};.,\-+=*\/%]*$/.test(CODE)) {
                    throw new Error("检测到非法字符。");
                }
                return eval(CODE);
            } catch (error) {
                console.error("错误：", error);
                return false;
            }
        }

        restrictedReporterBlock({ CODE }) {
            CODE = cast.toString(CODE);
            try {
                if (!this.enabled) return "";
                if (!/^[a-zA-Z0-9\s()\[\]{};.,\-+=*\/%]*$/.test(CODE)) {
                    throw new Error("检测到非法字符。");
                }
                return eval(CODE);
            } catch (error) {
                console.error("错误：", error);
                return "";
            }
        }

        enableEval() {
            this.enabled = true;
        }

        disableEval() {
            this.enabled = false;
        }

        addScriptTag(args) {
            const id = cast.toString(args.ID);
            if (!this.tags?.[id]) {
                const scriptTag = document.createElement('script');
                scriptTag.id = id;
                document.body.appendChild(scriptTag);
                this.tags[id] = scriptTag;
            }
        }

        addScriptTagSrc(args) {
            const id = cast.toString(args.ID);
            const src = cast.toString(args.SRC);
            if (!this.tags?.[id]) {
                const scriptTag = document.createElement('script');
                scriptTag.id = id;
                scriptTag.src = src;
                document.body.appendChild(scriptTag);
                this.tags[id] = scriptTag;
            }
        }

        viewAllScriptTags() {
            const scriptTags = document.getElementsByTagName('script');
            let ids = [];
            for (let tag of scriptTags) {
                ids.push(tag.id || "");
            }
            return JSON.stringify(ids);
        }

        listTags(args) {
            const type = cast.toString(args.TYPE);
            const tags = document.getElementsByTagName(type);
            let ids = [];
            for (let tag of tags) {
                ids.push(tag.id || "");
            }
            return JSON.stringify(ids);
        }

        deleteScriptTag(args) {
            const id = cast.toString(args.ID);
            const scriptTag = this.tags[id];
            if (scriptTag) {
                scriptTag.remove();
                delete this.tags[id];
            }
        }

        setScriptInTag(args) {
            const id = cast.toString(args.ID);
            const script = cast.toString(args.SCRIPT);
            const scriptTag = this.tags?.[id];
            if (scriptTag) {
                scriptTag.textContent = script;
            }
        }

        getElementbyID(args) {
            const id = cast.toString(args.ID);
            const element = document.getElementById(id);
            return element ? element.outerHTML : "";
        }

        refreshScriptTag(args) {
            const id = cast.toString(args.ID);
            const scriptTag = this.tags?.[id];
            if (scriptTag) {
                scriptTag.remove();
                delete this.tags[id];
                this.addScriptTag({ ID: id });
            }
        }

        addStyleTag(args) {
            const id = cast.toString(args.ID);
            const style = cast.toString(args.STYLE);
            if (!this.tags?.[id]) {
                const styleTag = document.createElement('style');
                styleTag.id = id;
                styleTag.textContent = style;
                document.head.appendChild(styleTag);
                this.tags[id] = styleTag;
            }
        }

        addStyleTagWithSrc(args) {
            const id = cast.toString(args.ID);
            const src = cast.toString(args.SRC);
            if (!this.tags?.[id]) {
                const styleTag = document.createElement('link');
                styleTag.id = id;
                styleTag.rel = 'stylesheet';
                styleTag.href = src;
                document.head.appendChild(styleTag);
                this.tags[id] = styleTag;
            }
        }

        deleteStyleTag(args) {
            const id = cast.toString(args.ID);
            const styleTag = this.tags[id];
            if (styleTag) {
                styleTag.remove();
                delete this.tags[id];
            }
        }

    }

    Scratch.extensions.register(Scratch.vm.runtime.ext_MistiumEval = new EvalPlus());
})(Scratch);
