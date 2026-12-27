const categories = [
  ['移动与玩耍', ['walk','run','spin','stalk','bat','happy','roll','dig','sniff']],
  ['日常', ['idle','sit','loaf','sleep','eat','pant','groom','stretch','yawn','scratch','shakeoff','sneeze']],
  ['互动', ['shake','beg','hug','knead','listen','tilt','bow','belly','grab']],
  ['表情', ['bark','howl','guilty','playdead']],
  ['停止', ['none']],
];

function keyboard(bar,items) {
  if ('focusGroup' in HTMLElement.prototype) return;
  function activate(item) {
    for (const button of items) button.tabIndex = button === item ? 0 : -1;
  }
  activate(items[0]);
  bar.addEventListener('focusin', ({ target }) => {
    if (items.includes(target)) activate(target);
  });
  bar.addEventListener('keydown', event => {
    const index = items.indexOf(event.target);
    if (index < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    const sign = getComputedStyle(bar).direction === 'rtl' ? -1 : 1;
    const step = { ArrowLeft:-sign, ArrowRight:sign }[event.key];
    const next = event.key === 'Home' ? items[0] : event.key === 'End' ? items.at(-1) :
      step ? items[(index + step + items.length) % items.length] : null;
    if (!next) return;
    event.preventDefault();
    next.focus();
  });
}

// The native picker is a separate tab stop. It always names the active action,
// including actions without a shortcut, and retains native type-ahead.
export function actions(container, options, initial, icon, change) {
  const choices = new Map(options.map(option => [option[0],option]));
  const shortcuts = ['idle','walk',choices.has('groom') ? 'groom' : 'tilt','none'];
  const form = document.createElement('label');
  form.htmlFor = 'motion';
  form.className = 'motion-picker';
  form.innerHTML = '<span>全部动作</span>';
  const select = document.createElement('select');
  select.id = 'motion';
  select.setAttribute('aria-controls','viewport');
  for (const [title,names] of categories) {
    const group = document.createElement('optgroup');
    group.label = title;
    for (const id of names) {
      if (choices.has(id)) group.append(new Option(choices.get(id)[1],id));
    }
    if (group.children.length) select.append(group);
  }
  form.append(select);
  const toolbar = document.createElement('div');
  toolbar.className = 'motion-tools';
  toolbar.setAttribute('role','toolbar');
  toolbar.setAttribute('aria-label','常用动作');
  toolbar.setAttribute('aria-controls','viewport');
  toolbar.setAttribute('focusgroup','toolbar wrap');
  const group = document.createElement('div');
  group.setAttribute('role','group');
  group.setAttribute('aria-label','播放');
  toolbar.append(group);
  const buttons = [];
  let blocked = false;
  function label(button,id) {
    const [,name,symbol] = choices.get(id);
    button.value = id;
    button.innerHTML = `${icon(symbol)}<span>${name}</span>`;
  }
  function selectAction(id, notify = true) {
    if (blocked || !choices.has(id)) return;
    // Keep the last special action within one tap (and one keyboard
    // step from Stop), even after the picker switches to the static pose.
    if (id !== 'none' && !buttons.some(button => button.value === id)) label(buttons[2],id);
    select.value = id;
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.value === id));
    if (notify) change(id);
  }
  for (const id of shortcuts) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'anim-button';
    label(button,id);
    button.addEventListener('click', () => selectAction(button.value));
    if (id === 'none') {
      const line = document.createElement('span');
      line.setAttribute('role','separator');
      line.setAttribute('aria-orientation','vertical');
      toolbar.append(line,button);
    } else group.append(button);
    buttons.push(button);
  }
  keyboard(toolbar,buttons);
  select.addEventListener('change', () => selectAction(select.value));
  container.append(form,toolbar);
  selectAction(initial,false);
  return {
    disable(value) {
      blocked = select.disabled = value;
      for (const button of buttons) button.setAttribute('aria-disabled',String(value));
    },
  };
}

const expressionCategories = [
  ['模式', ['auto', 'normal']],
  ['开心与心动', ['happy', 'grin', 'sparkle', 'love', 'wink']],
  ['情绪与卖萌', ['teary', 'shy', 'surprised', 'sleepy', 'smug']],
  ['搞怪与生气', ['angry', 'dizzy']],
];

export function expressions(container, options, initial, icon, change) {
  const choices = new Map(options.map(option => [option[0], option]));
  const shortcuts = ['auto', 'happy', 'sparkle', 'love', 'angry'].filter(id => choices.has(id));
  const form = document.createElement('label');
  form.htmlFor = 'expression';
  form.className = 'motion-picker expr-picker';
  form.innerHTML = '<span>全部表情</span>';
  const select = document.createElement('select');
  select.id = 'expression';
  select.setAttribute('aria-controls', 'viewport');
  const seen = new Set();
  for (const [title, names] of expressionCategories) {
    const group = document.createElement('optgroup');
    group.label = title;
    for (const id of names) {
      if (choices.has(id)) {
        group.append(new Option(choices.get(id)[1], id));
        seen.add(id);
      }
    }
    if (group.children.length) select.append(group);
  }
  for (const [id, name] of options) {
    if (!seen.has(id)) select.append(new Option(name, id));
  }
  form.append(select);

  const toolbar = document.createElement('div');
  toolbar.className = 'motion-tools expr-tools';
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', '常用表情');
  toolbar.setAttribute('aria-controls', 'viewport');
  toolbar.setAttribute('focusgroup', 'toolbar wrap');
  const group = document.createElement('div');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', '像素表情');

  const buttons = [];
  let blocked = false;
  function label(button, id) {
    const [, name, symbol] = choices.get(id);
    button.value = id;
    button.title = name;
    button.innerHTML = `${icon(symbol)}<span>${name}</span>`;
  }

  for (const id of shortcuts) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'anim-button expr-button';
    label(button, id);
    button.addEventListener('click', () => selectExpression(button.value));
    if (id === 'auto') {
      const line = document.createElement('span');
      line.setAttribute('role', 'separator');
      line.setAttribute('aria-orientation', 'vertical');
      toolbar.append(button, line);
    } else {
      group.append(button);
    }
    buttons.push(button);
  }
  if (group.children.length) toolbar.append(group);

  const dynamicButton = buttons.at(-1);
  function selectExpression(id, notify = true) {
    if (blocked || !choices.has(id)) return;
    // Keep the last picked special expression within one tap, just like the action bar.
    if (id !== 'auto' && id !== 'normal' && dynamicButton && !buttons.some(button => button.value === id)) {
      label(dynamicButton, id);
    }
    select.value = id;
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.value === id));
    if (notify) change(id);
  }

  keyboard(toolbar, buttons);
  select.addEventListener('change', () => selectExpression(select.value));
  container.append(form, toolbar);
  selectExpression(initial, false);
  return {
    disable(value) {
      blocked = select.disabled = value;
      for (const button of buttons) button.setAttribute('aria-disabled', String(value));
    },
  };
}
