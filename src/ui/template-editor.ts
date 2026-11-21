import { CHANNEL_LABELS, CHANNELS } from "../channels/names";
import { builtinTemplateFor } from "../template/registry";
import type { Project } from "../types";
import { attr, esc } from "./escape";

export function templateEditor(project: Project): string {
  const options = CHANNELS.map((channel) => {
    const builtin = builtinTemplateFor(channel);
    return `<option value="${channel}" data-template="${attr(project.template[channel] || "")}" data-builtin="${attr(builtin.source)}" data-format="${builtin.format}">${esc(CHANNEL_LABELS[channel])} · ${builtin.name}</option>`;
  }).join("");
  return `<div class="card template-editor-card">
    <strong>项目级通道模板</strong>
    <p class="hint">变量使用双花括号转义输出，三花括号原始输出；支持 if / unless / each / with / ifEq 和白名单 Helper。Slack / Discord 自定义模板必须渲染为 JSON 对象。</p>
    <form id="template-form" method="post" action="/api/projects/${attr(project.id)}/template">
      <div class="cred-grid">
        <div class="field"><label>通道与内置模板</label><select id="template-channel" name="template_channel">${options}</select></div>
        <div class="field"><label>模板选择</label><select id="template-name" name="template_name"><option value="builtin">使用内置模板</option><option value="custom">自定义模板</option></select></div>
      </div>
      <div class="field"><label>自定义模板编辑器（CodeMirror 6）</label><textarea id="template-editor" name="template_source" rows="14" spellcheck="false">${esc(builtinTemplateFor("email").source)}</textarea></div>
      <div class="row"><button type="submit">保存通道模板</button><span class="hint">选择“使用内置模板”会删除该项目覆盖。</span></div>
    </form>
  </div>
  <script type="module">
    const templateChannel = document.getElementById("template-channel");
    const templateName = document.getElementById("template-name");
    const templateArea = document.getElementById("template-editor");
    const templateForm = document.getElementById("template-form");
    let templateView;
    const selectedOption = () => templateChannel.options[templateChannel.selectedIndex];
    const syncTemplateArea = () => {
      if (templateView) templateArea.value = templateView.state.doc.toString();
    };
    const setTemplateValue = (value) => {
      if (templateView) {
        templateView.dispatch({ changes: { from: 0, to: templateView.state.doc.length, insert: value } });
      }
      templateArea.value = value;
    };
    const selectTemplate = () => {
      const option = selectedOption();
      const custom = option.dataset.template || "";
      templateName.value = custom ? "custom" : "builtin";
      setTemplateValue(custom || option.dataset.builtin || "");
    };
    const selectMode = () => {
      const option = selectedOption();
      const custom = option.dataset.template || "";
      setTemplateValue(templateName.value === "custom" ? custom || option.dataset.builtin || "" : option.dataset.builtin || "");
    };
    templateChannel.addEventListener("change", selectTemplate);
    templateName.addEventListener("change", selectMode);
    templateForm.addEventListener("submit", syncTemplateArea);
    selectTemplate();
    try {
      const [editor, language, mode] = await Promise.all([
        import("https://cdn.jsdelivr.net/npm/codemirror@6.0.1/+esm"),
        import("https://cdn.jsdelivr.net/npm/@codemirror/language@6.11.0/+esm"),
        import("https://cdn.jsdelivr.net/npm/@codemirror/legacy-modes@6.5.0/mode/handlebars.js/+esm"),
      ]);
      templateView = new editor.EditorView({
        doc: templateArea.value,
        extensions: [
          editor.basicSetup,
          language.StreamLanguage.define(mode.handlebars),
          editor.EditorView.updateListener.of((update) => {
            if (update.docChanged) templateArea.value = templateView.state.doc.toString();
          }),
        ],
        parent: templateArea.parentElement,
      });
      templateArea.hidden = true;
    } catch {
      templateArea.hidden = false;
    }
  </script>`;
}
