(() => {
  let d, React;
  const h = (...args) => React.createElement(...args);
  const edits = new Map(), dirty = new Set();
  let running = false, renderer = false, dialog;
  const D = () => d.design.Design;
  function refresh(m) {
    dirty.add(m.id);
    d.common.flux.Dispatcher.dispatch({type:'MESSAGE_UPDATE', guildId:m.guildId, message:{id:m.id,channel_id:m.channelId}});
  }
  function prompt(title, note, initial, save, undo) {
    const {AlertModal, AlertActionButton, TextArea} = D(), alerts = d.actions.AlertActionCreators;
    const key = 'vez-local-' + title;
    let text = initial;
    dialog = key;
    const button = (name, variant, fn) => h(AlertActionButton, {text:name, variant, onPress:() => {
      alerts.dismissAlert(key); dialog = null; if (running && fn) fn();
    }});
    alerts.openAlert(key, h(AlertModal, {title, content:note,
      extraContent:h(TextArea,{defaultValue:text,onChange:v => {text=v;}}),
      actions:h(React.Fragment,null,button(title === 'Message link' ? 'Open' : 'Save locally','primary',() => save(text)), undo && button('Restore original','secondary',undo),button('Cancel','secondary'))}));
  }
  function toast(s) { const t = valenced.react.ReactNative.ToastAndroid; t.show(s,t.LONG); }
  function editor(m) {
    if (!renderer) return toast('Open the chat first so the message renderer can load.');
    const old = edits.get(m.id);
    prompt('Edit locally','Only this chat row on your device changes.',old?.text ?? m.text,
      text => {edits.set(m.id,{...m,text}); refresh(m);},old && (() => {edits.delete(m.id);refresh(m);}));
  }
  function byLink() {
    prompt('Message link','Paste a link copied from a message you have opened on this device.','',s => {
      const match = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/channels\/(@me|\d+)\/(\d+)\/(\d+)(?:[?#].*)?$/i.exec(s.trim());
      if (!match) return toast('Not a Discord message link.');
      const [,guild,channelId,id] = match, msg = d.flux.Stores.MessageStore.getMessage(channelId,id);
      if (!msg) return toast('Open the message in chat first, then try again.');
      editor({id,channelId,guildId:guild === '@me' ? undefined : guild,text:msg.content ?? ''});
    });
  }
  function addRow(tree, press) {
    let added = false;
    function visit(node) {
      if (added) return node;
      if (Array.isArray(node)) {
        const out = node.slice();
        for (let i = out.length - 1; i >= 0 && !added; --i) out[i] = visit(out[i]);
        return out;
      }
      if (!React.isValidElement(node)) return node;
      const p = node.props;
      if ((typeof p.label === 'string' && typeof p.onPress === 'function') || (typeof p.message === 'string' && typeof p.onPressRow === 'function')) {
        added = true;
        const props = typeof p.onPressRow === 'function' ? {message:'Edit locally',onPressRow:press} : {label:'Edit locally',onPress:press};
        return h(React.Fragment,{key:node.key ?? 'vez-actions'},node,h(node.type,{...props,key:'vez-edit'}));
      }
      if (node.type === D().ActionSheet) {
        added = true;
        return React.cloneElement(node,{},p.children,h(D().ActionSheetRow.Group,{key:'vez-edit'},h(D().ActionSheetRow,{label:'Edit locally',onPress:press})));
      }
      return p.children == null || typeof p.children === 'function' ? node : React.cloneElement(node,{},visit(p.children));
    }
    return visit(tree);
  }
  return {default:plugin({
    SettingsComponent() {
      const {TableRowGroup,TableRow} = D();
      return h(TableRowGroup,null,h(TableRow,{label:'Edit by message link',onPress:byLink}));
    },
    start({cleanup}) {
      d = valenced.discord; React = valenced.react.React;
      running = true;
      const f = valenced.modules.finders, patch = valenced.patcher, sheets = d.actions.ActionSheetActionCreators;
      cleanup(f.getModules(f.filters.withName('RowManager'),({prototype}) => {
        cleanup(patch.instead(prototype,'generate',function(args,original){
          const row = original.apply(this,args);
          if (row?.type !== 1 || !row.message) return row;
          const id = row.message.id, changed = dirty.delete(id), edit = edits.get(id);
          if (edit) return {...row,changeType:2,message:{...row.message,content:[{type:'text',content:edit.text}]}};
          return changed ? {...row,changeType:2} : row;
        })); renderer = true;
      }));
      let removeSheet, epoch = 0;
      cleanup(patch.before(sheets,'openLazy',args => {
        const [promise,key,props] = args, msg = props?.message;
        if (!['MessageLongPressActionSheet','MessageActionSheet'].includes(key) || !msg?.id || !promise?.then) return args;
        const current = ++epoch, m = {id:msg.id,channelId:msg.channel_id ?? props.channel?.id,guildId:props.channel?.guild_id,text:msg.content ?? ''};
        args[0] = promise.then(mod => {
          if (!running || current !== epoch || !m.channelId || typeof mod?.default !== 'function') return mod;
          removeSheet?.();
          removeSheet = patch.after(mod,'default',tree => addRow(tree,() => {sheets.hideActionSheet(); editor(m);}));
          return mod;
        }); return args;
      }));
      cleanup(() => {
        running = false; renderer = false; ++epoch; removeSheet?.();
        if (dialog) d.actions.AlertActionCreators.dismissAlert(dialog);
        for (const [id,m] of edits) {edits.delete(id);refresh(m);} dirty.clear();
      });
    }
  })};
})()
