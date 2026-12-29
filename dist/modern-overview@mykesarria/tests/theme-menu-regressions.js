#!/usr/bin/env node
'use strict';
const assert = require('assert/strict');
const A = require('./access');
const fs = require('fs');
const path = require('path');
const {createRuntime} = require('./runtime-harness');
let passed = 0;
function test(name,run) { run(); passed++; console.log('PASS '+name); }
const colors = {
    theme_bg_color:[245,246,248], theme_fg_color:[25,29,35],
    theme_base_color:[255,255,255], theme_text_color:[20,24,30],
    theme_selected_bg_color:[0,153,204], theme_selected_fg_color:[255,255,255]
};
function clean(r,controller,source) {
    controller?.destroy(); source?.destroy(); A.symbol(r, 'release')(); r.advance(1000);
    assert.equal(r.timers.size,0);
    assert.equal(r.gtkSettings._handlers.size,0);
    assert.ok(r.gtkContexts.every(context => context._handlers.size === 0));
    assert.equal(r.main.uiGroup.children.length,0);
    assert.equal(r.modalCount,0,'popup modal grab is released');
    assert.equal(r.stage._handlers.size,0,'popup stage handlers are released');
}
function menuRuntime(options = {}, windows = []) {
    const r = createRuntime(options);
    r.controller = new (A.symbol(r, 'AppContextMenuController'))();
    r.source = new r.Actor({x:300,y:240,width:120,height:100});
    r.app = {get_name:()=> 'Test app',get_windows:()=>windows};
    return r;
}
function color(style,property) {
    const value = style.match(new RegExp('(?:^|;)\\s*'+property+': rgba\\(([^)]+)\\)'));
    assert.ok(value,property+' in '+style);
    return value[1].split(',').map(Number);
}
function contrast(a,b) {
    const luminance = c => c.slice(0,3).map(v=>v/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4)
        .reduce((sum,v,i)=>sum+v*[0.2126,0.7152,0.0722][i],0);
    const l1=luminance(a),l2=luminance(b);
    return (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);
}
function composite(foreground,background) {
    return foreground.slice(0,3).map((value,index)=>Math.round(value*foreground[3]+background[index]*(1-foreground[3])));
}
function backdropSamples(style) {
    return ['background-gradient-start','background-gradient-end'].flatMap(property=>
        [[0,0,0],[255,255,255]].map(wallpaper=>composite(color(style,property),wallpaper)));
}
function labelsWithin(actor) {
    return actor.get_children().flatMap(child=>
        (child.style_class || '').startsWith('cmo-result-') && child.clutter_text ? [child] : labelsWithin(child));
}

function gridRuntime(options = {}, windows = []) {
    const r=createRuntime(options);
    const entries=['First app','Second app','Third app'].map((name,index)=>({
        ...A.symbol(r, '_buildAppSearchMetadata')(name,'','',index+'.desktop'),
        app:{get_name:()=>name,get_windows:()=>windows}
    }));
    A.owner(r, 'getAppCatalog').getAppCatalog=()=>entries;
    r.grid=new (A.symbol(r, 'AppGrid'))();
    r.grid.setAvailWidth(800); r.grid.prepare();
    r.controller=r.grid._contextMenu;
    r.source=r.grid._buttons[0];
    r.finish=()=>{r.grid.destroy(); A.symbol(r, 'releaseAppCatalog')(); clean(r); assert.deepEqual(r.errors,[]);};
    return r;
}

// Route through the modal manager before actor handlers, including child
// icons/labels. Direct button.emit() alone hid the original native regression.
function dispatch(r, source, type, symbol = 0, mouseButton = 1) {
    const types=r.imports.gi.Clutter.EventType;
    // Pointer events carry stage coordinates; this one is over the source.
    const event={type:()=>type,get_source:()=>source,get_button:()=>mouseButton,get_key_symbol:()=>symbol,
        get_coords:()=>source?.get_transformed_position?.() ?? [0,0]};
    const names=new Map([[types.ENTER,'enter-event'],[types.LEAVE,'leave-event'],
        [types.MOTION,'motion-event'],[types.BUTTON_PRESS,'button-press-event'],
        [types.BUTTON_RELEASE,'button-release-event'],[types.KEY_PRESS,'key-press-event'],[types.SCROLL,'scroll-event']]);
    const name=names.get(type), capture=type===types.ENTER || type===types.LEAVE ? name : 'captured-event';
    for (const handler of [...r.stage._handlers.values()])
        if (handler.name===capture && handler.callback(r.stage,event)) return true;
    for (let actor=source; actor && actor!==r.stage; actor=actor.get_parent()) {
        if (type===types.ENTER || type===types.LEAVE) {
            actor.hover=type===types.ENTER;
            actor.emit('notify::hover');
        }
        if (actor.emit(name,event)) return true;
    }
    return false;
}

test('grid hover and keyboard focus keep icons and labels at their native scale', () => {
    for (const animations of [true, false]) {
        const r=gridRuntime({extensionSettings:{'overview-animations':animations}}), source=r.source;
        const box=source.get_first_child(), icon=box.get_first_child(), label=box.get_children()[1];
        const normal=source.style, created=r.stats.created;
        const crisp=()=>{
            for (const actor of [source,box,icon,label]) {
                assert.equal(actor.scale_x,1);
                assert.equal(actor.scale_y,1);
            }
            assert.ok(box.get_first_child()===icon, 'hover must reuse the native icon texture');
            assert.equal(r.stats.created,created);
        };
        const types=r.imports.gi.Clutter.EventType;
        dispatch(r,icon,types.ENTER);
        assert.notEqual(source.style,normal, 'hover retains its color feedback');
        crisp(); r.advance(40); crisp(); r.advance(200); crisp();
        dispatch(r,icon,types.LEAVE);
        assert.equal(source.style,normal);
        source.grab_key_focus();
        assert.notEqual(source.style,normal, 'keyboard selection remains visible');
        crisp(); r.advance(200); crisp();
        dispatch(r,icon,types.ENTER); dispatch(r,icon,types.LEAVE); crisp();
        r.finish();
    }
});

test('opening an app popup retains source selection after native focus transfer and pointer leave', () => {
    for (const keyboard of [false,true]) {
        const r=gridRuntime({gtkPalette:{...colors}}), source=r.source, label=labelsWithin(source)[0] || source.get_first_child().get_children()[1];
        const types=r.imports.gi.Clutter.EventType;
        if (keyboard) source.grab_key_focus(); else r.grid.actor.grab_key_focus();
        dispatch(r,source,types.ENTER);
        assert.ok(r.grid.openAppContextMenu(source._overviewApp,source));
        r.advance(0);
        assert.ok(r.controller._menu.actor.contains(r.stage.get_key_focus()));
        dispatch(r,source,types.LEAVE);
        assert.deepEqual(color(source.style,'background-color'),[...colors.theme_selected_bg_color,1]);
        assert.ok(contrast(color(source.style,'background-color'),color(label.style,'color'))>=4.5);
        assert.equal(source.scale_x,1);
        assert.equal(source.scale_y,1);
        r.controller.close(false);
        if (!keyboard) assert.equal(color(source.style,'background-color')[3],0);
        r.finish();
    }
});

test('hover crosses sibling app icons with a popup and inline window submenu open without stealing focus', () => {
    const r=gridRuntime({},[{get_title:()=> 'Window one'},{get_title:()=> 'Window two'}]);
    const types=r.imports.gi.Clutter.EventType, other=r.grid._buttons[1], normal=other.style;
    r.grid.openAppContextMenu(r.source._overviewApp,r.source); r.advance(0);
    const menu=r.controller._menu, submenu=menu.items.find(item=>item.menu);
    submenu.menu.open();
    const item=submenu.menu.items[1]; item.actor.grab_key_focus();
    const focus=r.stage.get_key_focus(), selected=r.source.style;
    assert.equal(dispatch(r,other.get_first_child().get_first_child(),types.ENTER),false);
    assert.notEqual(other.style,normal);
    assert.equal(r.stage.get_key_focus(),focus);
    assert.equal(r.source.style,selected);
    assert.ok(menu.isOpen);
    assert.equal(dispatch(r,other,types.MOTION),false);
    assert.equal(dispatch(r,other.get_first_child().get_children()[1],types.LEAVE),false);
    assert.equal(other.style,normal);
    menu.actor.grab_key_focus();
    for (const row of submenu.menu.items) {
        const normal=row.actor.style;
        dispatch(r,row.actor,types.ENTER); assert.notEqual(row.actor.style,normal);
        dispatch(r,row.actor,types.LEAVE); assert.equal(row.actor.style,normal);
    }
    r.finish();
});

test('popup pointer feedback preserves outside-click dismissal and blocks underlying actions and scrolling', () => {
    const r=gridRuntime(), types=r.imports.gi.Clutter.EventType, other=r.grid._buttons[1];
    const outside=new r.Actor();
    let actions=0;
    other.connect('button-press-event',()=>{actions++;});
    other.connect('key-press-event',()=>{actions++;});
    other.connect('scroll-event',()=>{actions++;});
    for (const closeType of [types.BUTTON_PRESS,types.BUTTON_RELEASE]) {
        r.grid.openAppContextMenu(r.source._overviewApp,r.source); r.advance(0);
        assert.equal(dispatch(r,outside,types.MOTION),true,'unrelated actors remain blocked');
        assert.equal(dispatch(r,other,types.SCROLL),true);
        assert.equal(dispatch(r,other,types.KEY_PRESS),true);
        assert.equal(dispatch(r,other,closeType),true);
        assert.equal(actions,0,'dismissal does not activate the app underneath');
        assert.equal(r.controller.isOpen(),false);
        r.advance(0);
        const normal=other.style;
        dispatch(r,other,types.ENTER); assert.notEqual(other.style,normal);
        dispatch(r,other,types.LEAVE); assert.equal(other.style,normal);
    }
    outside.destroy(); r.finish();
});

test('pressing a popup source dismisses without launching Grid or Search actions', () => {
    for (const fromSearch of [false,true]) {
        const r=gridRuntime(), types=r.imports.gi.Clutter.EventType;
        let actions=0, pressed=false;
        const app=r.source._overviewApp;
        app.activate=()=>{actions++;};
        app.open_new_window=()=>{actions++;};
        const search=fromSearch ? new (A.symbol(r, 'SearchResults'))(A.symbol(r, 'getAppCatalog')(),null,
            (selected,source)=>r.grid.openAppContextMenu(selected,source)) : null;
        search?.search('first');
        const source=search ? search._resultButtons[0] : r.source;
        // A St.Button only emits clicked after it receives the matching press.
        source.connect('button-press-event',(_source,event)=>{pressed=event.get_button()===1;});
        source.connect('button-release-event',()=>{
            if (pressed) source.emit('clicked');
            pressed=false;
        });
        for (const button of [1,2,3]) {
            r.grid.openAppContextMenu(app,source); r.advance(0);
            const menu=r.controller._menu;
            dispatch(r,source,types.BUTTON_RELEASE,0,3);
            assert.ok(menu.isOpen,'the release that opened the popup must keep it open');
            const child=source.get_first_child().get_first_child();
            assert.equal(dispatch(r,child,types.BUTTON_PRESS,0,button),true);
            assert.equal(menu.isOpen,false);
            dispatch(r,child,types.BUTTON_RELEASE,0,button);
            r.advance(0);
            assert.equal(actions,0,'dismissal must not launch the source action');
            assert.equal(r.controller._menu,null);
        }
        dispatch(r,source,types.BUTTON_PRESS,0,1);
        dispatch(r,source,types.BUTTON_RELEASE,0,1);
        assert.equal(actions,1,'the source remains usable after popup dismissal');
        search?.destroy(); r.finish();
    }
});

test('Escape, source switching and repeated menu teardown release source highlights and native grabs', () => {
    const r=gridRuntime(), types=r.imports.gi.Clutter.EventType;
    const other=r.grid._buttons[1], original=r.source.style;
    r.grid.actor.grab_key_focus();
    for (let i=0;i<4;i++) {
        r.grid.openAppContextMenu(r.source._overviewApp,r.source); r.advance(0);
        r.grid.openAppContextMenu(other._overviewApp,other); r.advance(0);
        assert.equal(r.source.style,original);
        const menu=r.controller._menu;
        assert.equal(dispatch(r,menu.actor,types.KEY_PRESS,r.imports.gi.Clutter.KEY_Escape),true);
        r.advance(0);
        assert.equal(r.controller.isOpen(),false);
        assert.equal(r.modalCount,0);
        assert.equal(r.stage._handlers.size,0);
    }
    r.grid.openAppContextMenu(r.source._overviewApp,r.source);
    r.source.destroy(); r.advance(0);
    assert.equal(r.controller._menu,null);
    assert.equal(r.source._overviewSetContextMenuOpen,undefined);
    r.finish();
});

test('failed native popup opening rolls back the app highlight and pending focus work', () => {
    const r=gridRuntime(), original=r.source.style;
    const NativePopup=r.imports.ui.popupMenu.PopupMenu;
    r.imports.ui.popupMenu.PopupMenu=class extends NativePopup {open() {throw Error('injected native open failure');}};
    assert.equal(r.grid.openAppContextMenu(r.source._overviewApp,r.source),false);
    assert.equal(r.source.style,original);
    assert.equal(r.controller._menu,null);
    assert.equal(r.errors.length,1); r.errors.length=0;
    r.finish();
});

test('right-click transfers search selection and leaves only the clicked result highlighted', () => {
    for (const wayland of [false,true]) for (const actorFocus of [false,true]) {
        const r=gridRuntime({gtkPalette:{...colors},wayland}), types=r.imports.gi.Clutter.EventType;
        const search=new (A.symbol(r, 'SearchResults'))(A.symbol(r, 'getAppCatalog')(),null,(app,source)=>r.grid.openAppContextMenu(app,source));
        search.search('app');
        const [first,second,third]=search._resultButtons;
        if (actorFocus) search.focusFirst();
        else { r.grid.actor.grab_key_focus(); search._selectResult(first,true); }
        const selectedColor=[...colors.theme_selected_bg_color,1];
        assert.deepEqual(color(first.style,'background-color'),selectedColor);
        assert.equal(dispatch(r,second,types.BUTTON_PRESS,0,3),true);
        r.advance(0);
        const menu=r.controller._menu;
        assert.equal(search._selectedResult,second);
        assert.notDeepEqual(color(first.style,'background-color'),selectedColor);
        assert.deepEqual(color(second.style,'background-color'),selectedColor);
        assert.ok(menu.actor.contains(r.stage.get_key_focus()));
        dispatch(r,first,types.ENTER); dispatch(r,first,types.LEAVE);
        assert.equal(search._selectedResult,second,'hover must not replace the clicked selection');
        assert.equal(search._lastQuery,'app');
        assert.ok(menu.isOpen);
        r.controller.close(false);
        assert.equal(search._selectedResult,second);
        assert.deepEqual(color(second.style,'background-color'),selectedColor);
        search.navigateFromSearchEntry(r.imports.gi.Clutter.KEY_Down);
        assert.equal(search._selectedResult,third,'keyboard navigation resumes from the clicked result');
        search.destroy(); r.finish();
    }
});

test('app popup stays centered on the transformed source on offset monitors at two scales', () => {
    for (const scale of [1,2]) for (const origin of [[0,0],[1920,-200],[-1600,120]]) {
        const r = menuRuntime(); r.shell.ui_scale=scale;
        const monitor={x:origin[0],y:origin[1],width:1600,height:1000};
        r.main.layoutManager.monitors=[monitor]; r.main.layoutManager.primaryMonitor=monitor;
        // Local actor coordinates differ from its scrolled/transformed stage position.
        const sourceX=monitor.x+620,sourceY=monitor.y+240;
        r.source.get_transformed_position=()=>[sourceX,sourceY];
        r.source.get_transformed_size=()=>[120*scale,100*scale];
        assert.equal(r.controller.open(r.app,r.source),true);
        const menu=r.controller._menu;
        assert.equal(menu._orientation,r.imports.gi.St.Side.TOP);
        assert.equal(menu.sourceActor,r.source);
        assert.match(menu.actor.style_class,/\bmenu-top\b/);
        assert.equal(menu.actor.x+menu.actor.width/2,sourceX+60*scale);
        assert.equal(menu.actor.y,sourceY+100*scale);
        assert.ok([menu.actor.x,menu.actor.y].every(Number.isFinite));
        clean(r,r.controller,r.source); assert.deepEqual(r.errors,[]);
    }
});

test('edge popups stay within their monitor and retain native size limits after a theme change', () => {
    const options={gtkPalette:{...colors},menuInsets:{top:30,bottom:44,left:0,right:0}};
    const r=menuRuntime(options);
    const monitor={x:1920,y:-100,width:1280,height:900};
    r.main.layoutManager.monitors=[monitor]; r.main.layoutManager.primaryMonitor=monitor;
    r.source.set_position(3130,700); r.source.set_size(60,40);
    assert.equal(r.controller.open(r.app,r.source),true);
    const menu=r.controller._menu;
    assert.ok(menu.sideFlipped);
    assert.equal(menu.actor.x+menu.actor.width,monitor.x+monitor.width);
    assert.equal(menu.actor.y+menu.actor.height,monitor.y+monitor.height-44);
    assert.match(menu.actor.style,/max-height: 826px;/);
    assert.match(menu.actor.style,/max-width: 1280px;/);
    assert.deepEqual(color(menu.actor.style,'background-color').slice(0,3),colors.theme_bg_color);
    assert.equal(color(menu.actor.style,'background-color')[3],0,'outer Bin must remain transparent');
    assert.deepEqual(color(menu.box.style,'background-color').slice(0,3),colors.theme_bg_color);
    assert.equal(color(menu.box.style,'background-color')[3],1,'inner box owns the light menu surface');
    options.gtkPalette={...colors,theme_bg_color:[30,32,36],theme_fg_color:[245,245,245]};
    r.gtkSettings.emit('notify::gtk-theme-name'); r.advance(0);
    assert.deepEqual(color(menu.actor.style,'background-color').slice(0,3),[30,32,36]);
    assert.equal(color(menu.actor.style,'background-color')[3],0);
    assert.deepEqual(color(menu.box.style,'background-color').slice(0,3),[30,32,36]);
    assert.match(menu.actor.style,/max-height: 826px;/);
    assert.match(menu.actor.style,/max-width: 1280px;/);
    // A later native size write is merged once; theme and native limits coexist.
    menu.actor.style='max-height: 600px; max-width: 900px;';
    assert.match(menu.actor.style,/max-height: 600px;/);
    assert.match(menu.actor.style,/background-color:/);
    const writes=r.stats.styles;
    A.symbol(r, 'bind')(menu.actor,'contextMenuFrame');
    assert.equal(r.stats.styles,writes);
    clean(r,r.controller,r.source); assert.deepEqual(r.errors,[]);
});

test('context menu has one painted surface and draws each separator as a thin palette line', () => {
    const r=menuRuntime({gtkPalette:{...colors}});
    assert.equal(r.controller.open(r.app,r.source),true);
    const menu=r.controller._menu;
    assert.match(menu.box.style_class,/overview-app-context-surface/);
    assert.equal(color(menu.actor.style,'background-color')[3],0,'the positioning Bin has no painted layer');
    assert.match(menu.actor.style,/border-image: none;/,'native menu textures must not paint a second surface');
    assert.match(menu.actor.style,/background-gradient-direction: none;/);
    assert.equal(color(menu.box.style,'background-color')[3],1,'only the content box is painted');
    const separator=menu.items.find(item=>item._drawingArea);
    assert.ok(separator,'native separator drawing area is available');
    assert.match(separator.actor.style_class,/overview-app-context-separator-row/);
    assert.match(separator._drawingArea.style,/-gradient-height: 1px;/);
    assert.match(separator._drawingArea.style,/-gradient-start: rgba\(/);
    assert.match(separator._drawingArea.style,/-gradient-end: rgba\(/);
    assert.doesNotMatch(separator.actor.style,/background-color:/,'the separator row never paints a band');
    const sectionSeparator=new r.Actor();
    A.symbol(r, 'bind')(sectionSeparator,'separator');
    assert.match(sectionSeparator.style,/background-color: rgba\(/,'search section separators retain a visible CSS line');
    sectionSeparator.destroy();
    clean(r,r.controller,r.source); assert.deepEqual(r.errors,[]);
});

test('multi-window submenu uses the inline native contract and follows keyboard selection', () => {
    const windows=['First','Second','Third'].map(title=>({get_title:()=>title}));
    const r=menuRuntime({},windows), activated=[];
    r.main.activateWindow=window=>activated.push(window);
    assert.equal(r.controller.open(r.app,r.source),true);
    const menu=r.controller._menu, submenu=menu.items.find(item=>item.menu);
    assert.ok(submenu);
    assert.equal(typeof submenu.menu.setCustomStyleClass,'undefined');
    assert.match(submenu.menu.actor.style_class,/popup-sub-menu/);
    assert.equal(submenu.menu.items.length,3);
    const parent=menu.items.find(item=>item.label?.text==='Open');
    for (const item of [parent,submenu,...submenu.menu.items]) {
        const normal=item.actor.style;
        item.actor.emit('key-focus-in');
        assert.notEqual(item.actor.style,normal);
        item.actor.emit('key-focus-out');
        assert.equal(item.actor.style,normal);
        item.actor.hover=true; item.actor.emit('notify::hover');
        assert.notEqual(item.actor.style,normal);
        item.actor.hover=false; item.actor.emit('notify::hover');
        assert.equal(item.actor.style,normal);
    }
    submenu.menu.items[1].emit('activate');
    assert.deepEqual(activated,[windows[1]]);
    clean(r,r.controller,r.source); assert.deepEqual(r.errors,[]);
});

test('mounted Grid labels follow pointer, keyboard and live theme colors over the translucent backdrop', () => {
    const options={gtkPalette:{...colors}}, r=createRuntime(options);
    const entry={...A.symbol(r, '_buildAppSearchMetadata')('Firefox','','','firefox.desktop'),app:{get_name:()=> 'Firefox'}};
    A.owner(r, 'getAppCatalog').getAppCatalog=()=>[entry];
    const grid=new (A.symbol(r, 'AppGrid'))(null);
    grid.setAvailWidth(800); grid.prepare();
    const button=grid._buttons[0], label=button.get_first_child().get_children()[1], backdrop=new r.Actor();
    A.symbol(r, 'bind')(backdrop,'backdrop');
    const count=r.stats.created;
    for (const [base,text] of [[[245,246,248],[25,29,35]],[[30,32,36],[245,245,245]],[[124,124,124],[0,0,0]]]) {
        options.gtkPalette={...colors,theme_bg_color:base,theme_fg_color:text};
        r.gtkSettings.emit('notify::gtk-theme-name'); r.advance(0);
        const samples=backdropSamples(backdrop.style);
        for (const background of samples) assert.ok(contrast(background,color(label.style,'color'))>=4.5,'normal label '+label.style);
        button.emit('enter-event');
        for (const background of samples) assert.ok(contrast(composite(color(button.style,'background-color'),background),color(label.style,'color'))>=4.5,'hover label '+label.style);
        button.grab_key_focus();
        assert.ok(contrast(color(button.style,'background-color'),color(label.style,'color'))>=4.5);
        r.stage.set_key_focus(null); button.emit('leave-event');
        for (const background of samples) assert.ok(contrast(background,color(label.style,'color'))>=4.5,'restored label '+label.style);
    }
    assert.equal(r.stats.created,count,'changing color keeps the mounted app and label');
    grid.destroy(); backdrop.destroy(); A.symbol(r, 'releaseAppCatalog')(); clean(r);
    assert.equal(label._handlers.size,0); assert.deepEqual(r.errors,[]);
});

test('app, calculator, file and web result labels keep contrast while selection and theme change', () => {
    for (const base of [[245,246,248],[30,32,36]]) for (const accent of [[0,153,204],[20,30,60],[255,220,50]]) {
        const options={gtkPalette:{...colors,theme_bg_color:base,theme_fg_color:base[0]>100?[25,29,35]:[245,245,245],theme_selected_bg_color:accent}};
        const r=createRuntime(options);
        const entry={...A.symbol(r, '_buildAppSearchMetadata')('Firefox','Web browser','','firefox.desktop'),app:{get_name:()=> 'Firefox'}};
        const search=new (A.symbol(r, 'SearchResults'))([entry]), backdrop=new r.Actor();
        A.symbol(r, 'bind')(backdrop,'backdrop');
        search.search('firefox');
        const file=search._makeFileRow({path:'/test-home/report.txt',name:'report.txt',isDirectory:false});
        search._content.add_actor(file);
        search._buildCalcSection('2+2');
        assert.equal(search._resultButtons.length,4,'exercise each result provider');
        const actors=search._resultButtons.slice();
        for (const button of actors) {
            const labels=labelsWithin(button);
            assert.ok(labels.some(label=>label.style_class==='cmo-result-label'));
            assert.ok(labels.some(label=>label.style_class==='cmo-result-description'));
            search._selectResult(button,true);
            for (const label of labels) assert.ok(contrast(color(button.style,'background-color'),color(label.style,'color'))>=4.5,'selected '+label.style);
            // The query and chosen row survive a GTK change; label state must
            // use the new accent, even while native text focus is elsewhere.
            const newAccent=accent[0]===20?[0,153,204]:[20,30,60];
            options.gtkPalette={...options.gtkPalette,theme_selected_bg_color:newAccent};
            r.gtkSettings.emit('notify::gtk-theme-name'); r.advance(0);
            assert.equal(search._selectedResult,button);
            for (const label of labels) assert.ok(contrast(color(button.style,'background-color'),color(label.style,'color'))>=4.5,'live selection '+label.style);
        }
        const selected=search._selectedResult;
        const surfaces=backdropSamples(backdrop.style).map(background=>composite(color(search._card.style,'background-color'),background));
        for (const button of actors.filter(button=>button!==selected)) {
            for (const label of labelsWithin(button)) for (const background of surfaces)
                assert.ok(contrast(background,color(label.style,'color'))>=4.5,'unselected '+label.style);
            button.emit('enter-event');
            for (const label of labelsWithin(button))
                assert.ok(contrast(color(button.style,'background-color'),color(label.style,'color'))>=4.5,'hover '+label.style);
            button.emit('leave-event');
        }
        assert.equal(search._lastQuery,'firefox');
        assert.deepEqual(search._resultButtons,actors,'colors do not replace results');
        search.destroy(); backdrop.destroy(); A.symbol(r, 'releaseAppCatalog')(); clean(r);
        assert.deepEqual(r.errors,[]);
    }
});

test('destroying an app source cancels menu focus work and all theme style watchers', () => {
    const r=menuRuntime({gtkPalette:{...colors}});
    assert.equal(r.controller.open(r.app,r.source),true);
    const menu=r.controller._menu;
    assert.ok(r.controller._focusIdleId);
    r.main.popup_rendering_actor = menu.actor;
    r.source.destroy(); r.advance(0);
    assert.equal(r.controller._menu,null);
    assert.equal(r.main.popup_rendering_actor,null);
    assert.equal(menu.actor.destroyed,true);
    assert.equal(menu.actor._handlers.size,0);
    clean(r,r.controller,r.source); assert.deepEqual(r.errors,[]);
});

test('a failed app menu population releases the partial menu and source handlers', () => {
    const r=menuRuntime();
    r.controller._populate=()=>{throw Error('injected app metadata failure');};
    assert.equal(r.controller.open(r.app,r.source),false);
    assert.equal(r.source._handlers.size,0);
    assert.equal(r.controller._menu,null);
    assert.equal(r.errors.length,1);
    clean(r,r.controller,r.source);
});

test('GTK entry and accent colors take precedence over a different Cinnamon desktop theme', () => {
    const r=createRuntime({gtkPalette:{...colors}}), theme=r.modules.theme;
    const entry=new r.Actor(), selected=new r.Actor(), backdrop=new r.Actor();
    theme.bind(entry,'entry'); theme.bind(selected,'viewButton',true); theme.bind(backdrop,'backdrop');
    assert.equal(r.gtkContexts.length,3);
    assert.ok(r.gtkStats.lookups>0,'must exercise GTK lookup_color, not only the St fallback');
    assert.deepEqual(color(entry.style,'background-color').slice(0,3),[255,255,255]);
    assert.deepEqual(color(selected.style,'background-color').slice(0,3),[0,153,204]);
    assert.deepEqual(color(selected.style,'color').slice(0,3),[0,0,0]);
    assert.ok(color(backdrop.style,'background-color')[0]<225,'light backdrop has a restrained tint');
    clean(r); [entry,selected,backdrop].forEach(actor=>actor.destroy());
});

test('selected app, row and every direct text role remain readable on light and dark accents', () => {
    for (const accent of [[120,174,237],[0,153,204],[53,132,228],[128,128,128],[255,255,0],[20,30,60]]) {
        const r=createRuntime({gtkPalette:{...colors,theme_selected_bg_color:accent,theme_selected_fg_color:[241,234,220]}});
        const theme=r.modules.theme, row=new r.Actor(), desc=new r.Actor(), resultLabel=new r.Actor(), app=new r.Actor(), appLabel=new r.Actor();
        theme.bind(row,'result','selected'); theme.bind(desc,'description',false,row); theme.bind(resultLabel,'resultLabel',false,row);
        theme.bind(app,'app','selected'); theme.bind(appLabel,'appLabel',false,app);
        for (const actor of [row,desc,resultLabel,app,appLabel]) assert.ok(contrast(accent,color(actor.style,'color'))>=4.5,accent+' '+actor.style);
        if (accent[0]===20) assert.deepEqual(color(row.style,'color').slice(0,3),[241,234,220],'preserve a readable GTK foreground');
        theme.bind(row,'result','hover'); theme.bind(desc,'description',false,row); theme.bind(resultLabel,'resultLabel',false,row);
        assert.ok(contrast(color(row.style,'background-color'),color(desc.style,'color'))>=4.5);
        clean(r); [row,desc,resultLabel,app,appLabel].forEach(actor=>actor.destroy());
    }
});

test('a softened text keeps to the side of the text it goes with', () => {
    const light=value=>value[0]+value[1]+value[2]>382;
    for (const [accent,selected] of [[[12,117,222],[255,255,255]],[[53,132,228],[255,255,255]],[[118,118,118],[255,255,255]],[[120,120,120],[0,0,0]]]) {
        const r=createRuntime({gtkPalette:{...colors,theme_bg_color:[46,46,51],theme_fg_color:[255,255,255],theme_selected_bg_color:accent,theme_selected_fg_color:selected}});
        const theme=r.modules.theme, row=new r.Actor(), desc=new r.Actor(), title=new r.Actor();
        for (const state of ['selected','hover','normal']) {
            theme.bind(row,'result',state); theme.bind(desc,'description',false,row); theme.bind(title,'resultLabel',false,row);
            assert.equal(light(color(desc.style,'color')),light(color(title.style,'color')),accent+' '+state+' '+desc.style+' '+title.style);
        }
        clean(r); [row,desc,title].forEach(actor=>actor.destroy());
    }
});

test('GTK-only settings changes coalesce and disconnect fully on release', () => {
    const options={gtkPalette:{...colors}}, r=createRuntime(options), theme=r.modules.theme, actor=new r.Actor();
    theme.bind(actor,'entry'); const lookups=r.gtkStats.lookups;
    options.gtkPalette={...colors,theme_base_color:[22,24,30],theme_text_color:[245,245,245]};
    for (let i=0;i<10;i++) r.gtkSettings.emit('notify::gtk-theme-name');
    assert.equal(r.gtkStats.lookups,lookups);
    r.advance(0);
    assert.equal(r.gtkStats.lookups,lookups*2,'one palette read for a settings burst');
    assert.deepEqual(color(actor.style,'background-color').slice(0,3),[22,24,30]);
    r.gtkSettings.emit('notify::gtk-application-prefer-dark-theme');
    clean(r); const finalLookups=r.gtkStats.lookups;
    r.gtkSettings.emit('notify::gtk-theme-name'); r.advance(0);
    assert.equal(r.gtkStats.lookups,finalLookups); actor.destroy();
});

test('entry and selected GTK style-context changes refresh only once', () => {
    const options={gtkPalette:{...colors}}, r=createRuntime(options), theme=r.modules.theme;
    const entry=new r.Actor(), selected=new r.Actor();
    theme.bind(entry,'entry'); theme.bind(selected,'viewButton',true);
    const lookups=r.gtkStats.lookups;
    options.gtkPalette={...colors,theme_base_color:[31,35,42],theme_selected_bg_color:[104,58,160]};
    r.gtkContexts[1].emit('changed');
    r.gtkContexts[2].emit('changed');
    assert.equal(r.gtkStats.lookups,lookups);
    r.advance(0);
    assert.equal(r.gtkStats.lookups,lookups*2);
    assert.deepEqual(color(entry.style,'background-color').slice(0,3),[31,35,42]);
    assert.deepEqual(color(selected.style,'background-color').slice(0,3),[104,58,160]);
    clean(r); entry.destroy(); selected.destroy();
});

test('GTK unavailable at startup recovers cached actors on reopening without duplicate listeners', () => {
    for (const failure of ['missing-settings','partial-signals']) {
        const r=createRuntime({gtkPalette:{...colors}}), theme=r.modules.theme;
        const getSettings=r.imports.gi.Gtk.Settings.get_default;
        const connect=r.gtkSettings.connect;
        if (failure==='missing-settings') r.imports.gi.Gtk.Settings.get_default=()=>null;
        else r.gtkSettings.connect=function(name,callback) {
            if (name==='notify::gtk-application-prefer-dark-theme') throw Error('startup unavailable');
            return connect.call(this,name,callback);
        };
        const entry=new r.Actor(); theme.bind(entry,'entry');
        assert.notDeepEqual(color(entry.style,'background-color').slice(0,3),colors.theme_base_color);
        r.imports.gi.Gtk.Settings.get_default=getSettings;
        r.gtkSettings.connect=connect;
        assert.equal(r.gtkSettings._handlers.size,0,'failed GTK setup releases partial connections');
        theme.initialize(true);
        assert.deepEqual(color(entry.style,'background-color').slice(0,3),colors.theme_base_color);
        const handlers=r.gtkSettings._handlers.size, contexts=r.gtkContexts.length, lookups=r.gtkStats.lookups;
        theme.initialize(true); theme.bind(entry,'entry');
        assert.equal(r.gtkSettings._handlers.size,handlers);
        assert.equal(r.gtkContexts.length,contexts); assert.equal(r.gtkStats.lookups,lookups);
        clean(r); entry.destroy();
    }
});

test('transparent and malformed GTK colors use a valid alias or the native fallback', () => {
    const r=createRuntime({gtkPalette:{theme_base_color:[NaN,0,0],theme_selected_bg_color:[100,20,10,0],selected_bg_color:[30,50,80]}});
    const entry=new r.Actor(), selected=new r.Actor();
    A.symbol(r, 'bind')(entry,'entry'); A.symbol(r, 'bind')(selected,'result',true);
    assert.deepEqual(color(entry.style,'background-color').slice(0,3),[20,23,34]);
    assert.deepEqual(color(selected.style,'background-color').slice(0,3),[30,50,80]);
    assert.doesNotMatch(entry.style+selected.style,/NaN|undefined/);
    clean(r); entry.destroy(); selected.destroy();
});

test('a failing GTK color lookup does not discard the rest of a custom theme', () => {
    const options={gtkPalette:{...colors}}, r=createRuntime(options), theme=r.modules.theme;
    const entry=new r.Actor(), selected=new r.Actor(), backdrop=new r.Actor();
    theme.bind(entry,'entry'); theme.bind(selected,'viewButton',true); theme.bind(backdrop,'backdrop');
    const [base,field,selection]=r.gtkContexts;
    const lookup=field.lookup_color.bind(field);
    field.lookup_color=name => {
        if (name==='theme_base_color') throw Error('broken custom-theme alias');
        return lookup(name);
    };
    base.get_background_color=()=>{throw Error('broken GTK fallback');};
    selection.get_background_color=()=>{throw Error('broken selected fallback');};
    options.gtkPalette={...colors,theme_bg_color:[236,238,240],view_bg_color:[249,250,251],
        theme_selected_bg_color:[38,95,158]};
    r.gtkSettings.emit('notify::gtk-theme-name'); r.advance(0);
    assert.deepEqual(color(backdrop.style,'background-color').slice(0,3),[182,183,185]);
    assert.deepEqual(color(entry.style,'background-color').slice(0,3),[249,250,251]);
    assert.deepEqual(color(selected.style,'background-color').slice(0,3),[38,95,158]);
    assert.doesNotMatch(entry.style+selected.style+backdrop.style,/NaN|undefined/);
    clean(r); [entry,selected,backdrop].forEach(actor=>actor.destroy());
});

test('hover and keyboard styles reuse cached colors including all direct text states', () => {
    const r=createRuntime({gtkPalette:{...colors}}), theme=r.modules.theme;
    const row=new r.Actor(), description=new r.Actor(), resultLabel=new r.Actor(), app=new r.Actor(), appLabel=new r.Actor(), root=new r.Actor();
    theme.bind(row,'result'); const lookups=r.gtkStats.lookups;
    for (const name of ['mix','css','readable','readableOn','legible','legibleOn','focusColor','luminance','rebuildDerived'])
        theme[name]=()=>{throw Error('color work during interaction: '+name);};
    for (let i=0;i<20;i++) for (const state of ['normal','hover','selected']) {
        theme.bind(row,'result',state); theme.bind(description,'description',false,row); theme.bind(resultLabel,'resultLabel',false,row);
        theme.bind(app,'app',state); theme.bind(appLabel,'appLabel',false,app); theme.bind(root,'root');
    }
    const styles=r.stats.styles;
    theme.bind(row,'result','selected'); theme.bind(description,'description',false,row); theme.bind(resultLabel,'resultLabel',false,row);
    assert.equal(r.stats.styles,styles,'identical visual states do not rewrite CSS');
    assert.equal(r.gtkStats.lookups,lookups);
    clean(r); [row,description,resultLabel,app,appLabel,root].forEach(actor=>actor.destroy());
});
test('polished surfaces keep restrained hierarchy and readable text across light and dark GTK palettes', () => {
    for (const [base,text] of [[[30,32,36],[245,245,245]],[[245,246,248],[25,29,35]]]) {
        const r=createRuntime({gtkPalette:{...colors,theme_bg_color:base,theme_fg_color:text}}), theme=r.modules.theme;
        const backdrop=new r.Actor(), switcher=new r.Actor(), card=new r.Actor(), caption=new r.Actor(), captionTitle=new r.Actor(), hint=new r.Actor(), entry=new r.Actor(), border=new r.Actor();
        theme.bind(backdrop,'backdrop'); theme.bind(switcher,'switcher'); theme.bind(card,'card'); theme.bind(caption,'caption'); theme.bind(captionTitle,'captionTitle');
        theme.bind(entry,'entry'); theme.bind(hint,'entryHint'); theme.bind(border,'windowBorder');
        const samples=backdropSamples(backdrop.style);
        const switcherBg=color(switcher.style,'background-color'), cardBg=color(card.style,'background-color'), captionBg=color(caption.style,'background-color'), titleBg=color(captionTitle.style,'background-color');
        assert.ok(cardBg[3]>switcherBg[3],'raised search card remains visually above the compact switcher');
        assert.equal(captionBg[3],0,'application icon container remains transparent');
        assert.ok(titleBg[3]>0.9,'only the window title restores the compact theme-derived surface');
        assert.ok(color(captionTitle.style,'border-color')[3]>0,'title surface keeps the subtle theme-derived outline');
        for (const background of samples) {
            assert.ok(contrast(composite(switcherBg,background),color(switcher.style,'color'))>=4.5);
            assert.ok(contrast(composite(cardBg,background),color(card.style,'color'))>=4.5);
            assert.ok(contrast(composite(titleBg,background),color(captionTitle.style,'color'))>=4.5,'window title remains readable on its own themed surface');
        }
        assert.ok(contrast(color(entry.style,'background-color'),color(hint.style,'color'))>=4.5,'search hint stays readable');
        assert.ok(color(switcher.style,'border-color')[3]>0 && color(card.style,'border-color')[3]>0,'surfaces keep subtle theme-derived outlines');
        const outline=color(border.style,'border-color');
        for (const background of samples)
            assert.ok(contrast(composite(outline,background),background)>=3,'the window chosen with the keyboard is marked (WCAG 1.4.11)');
        clean(r); [backdrop,switcher,card,caption,captionTitle,hint,entry,border].forEach(actor=>actor.destroy());
    }
});

test('grid labels and scrollbars stay visible over a dimmed bright wallpaper, not only over the tint', () => {
    // Zorin's dark themes write in a mid blue; the settled dark backdrop is the
    // wallpaper at backdropDim().brightness, up to a mid grey.
    for (const text of [[120,196,240],[245,245,245],[111,136,150]]) {
        const r=createRuntime({gtkPalette:{...colors,theme_bg_color:[18,28,38],theme_fg_color:text}}), theme=r.modules.theme;
        const label=new r.Actor(), root=new r.Actor(), bar=new r.Actor(), cardBar=new r.Actor(), card=new r.Actor();
        theme.bind(label,'appLabel'); theme.bind(root,'root'); theme.bind(bar,'gridScroll'); theme.bind(cardBar,'cardScroll'); theme.bind(card,'card');
        const grey=Math.round(255*A.symbol(r,'backdropDim')().brightness);
        for (const wallpaper of [[0,0,0],[grey,grey,grey]]) {
            for (const actor of [label,root]) assert.ok(contrast(wallpaper,color(actor.style,'color'))>=4.5,actor.style);
            assert.ok(contrast(wallpaper,color(bar.style,'background-color'))>=3,bar.style);
            assert.ok(contrast(composite(color(card.style,'background-color'),wallpaper),color(cardBar.style,'background-color'))>=2.9,cardBar.style);
        }
        clean(r); [label,root,bar,cardBar,card].forEach(actor=>actor.destroy());
    }
});

test('light Mint-like and custom GTK themes retain a visible wallpaper without a white wash', () => {
    for (const base of [[245,246,248],[255,255,255],[232,242,250]]) {
        const r=createRuntime({gtkPalette:{...colors,theme_bg_color:base}}), theme=r.modules.theme;
        const backdrop=new r.Actor(), gridLabel=new r.Actor();
        theme.bind(backdrop,'backdrop'); theme.bind(gridLabel,'root');
        const start=color(backdrop.style,'background-gradient-start');
        const end=color(backdrop.style,'background-gradient-end');
        const darkWallpaper=[12,35,48], whiteWallpaper=[255,255,255];
        const overDark=composite(start,darkWallpaper), overWhite=composite(start,whiteWallpaper);
        assert.ok(Math.max(...overWhite)<=222,'a white wallpaper must not become an absolute white surface');
        assert.ok(Math.min(...overDark)>140,'the light theme still reads as light on a dark wallpaper');
        assert.ok(Math.max(...overDark)<180,'dark wallpapers retain a restrained light-theme backdrop');
        assert.ok(overWhite[0]-overDark[0]>30,'wallpaper transmission remains visible');
        for (const sample of [overDark,overWhite,composite(end,darkWallpaper),composite(end,whiteWallpaper)])
            assert.ok(contrast(sample,color(gridLabel.style,'color'))>=4.5,'labels remain readable over the light tint');
        clean(r); backdrop.destroy(); gridLabel.destroy();
    }
});


test('typography hierarchy inherits the Cinnamon font and keeps outlines restrained', () => {
    const runtimeStylesheet=path.join(__dirname,'..','stylesheet.css');
    const sourceStylesheet=path.join(__dirname,'..','assets','stylesheet.css');
    const stylesheet=fs.readFileSync(fs.existsSync(runtimeStylesheet) ? runtimeStylesheet : sourceStylesheet,'utf8');
    const rule = selector => {
        const escaped=selector.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
        const match=stylesheet.match(new RegExp(escaped+'\\s*\\{([^}]*)\\}'));
        assert.ok(match,'missing CSS rule '+selector);
        return match[1];
    };
    assert.doesNotMatch(rule('.cmo-overview'),/font-family\s*:/,
        'Overview must inherit the Cinnamon/system font instead of forcing a generic family');
    assert.match(rule('.cmo-window-caption'),/spacing:\s*4px/,
        'window identity keeps icon/title spacing compact');
    assert.match(rule('.cmo-window-caption'),/background:\s*transparent/,
        'application icon remains outside any card surface');
    assert.match(rule('.cmo-window-caption'),/-cinnamon-caption-row-clearance:\s*5px/,
        'dense layouts reserve explicit clearance below each identity block');
    assert.match(rule('.cmo-window-title'),/font-size:\s*9pt/);
    // St multiplies pt, not px, by the system's text size (large text).
    assert.doesNotMatch(stylesheet.replace(/\/\*[^]*?\*\//g,''),/font-size:\s*[0-9.]+px/,'every text follows the text size of the system');
    assert.match(rule('.cmo-window-border'),/border:\s*2px\s+solid/,
        'the focus outline is drawn around the window and can be seen from a distance');
    assert.match(rule('.cmo-window-border'),/border-radius:\s*6px/);
    assert.match(rule('.cmo-window-title'),/padding:\s*4px\s+9px/);
    assert.match(rule('.cmo-window-title'),/border:\s*1px\s+solid/,
        'only the title receives the restored theme-derived surface outline');
    assert.match(rule('.cmo-window-title'),/border-radius:\s*9px/);
    assert.match(rule('.cmo-window-title'),/font-weight:\s*500/);
    assert.match(rule('.cmo-view-label'),/font-size:\s*9\.75pt/);
    assert.match(rule('.cmo-view-label'),/font-weight:\s*500/,
        'compact primary navigation uses medium weight instead of coarse small-size bold');
    assert.match(rule('.cmo-switcher'),/spacing:\s*4px/,
        'segmented control uses even chrome spacing so centered text is not composed on a half pixel');
    assert.match(rule('.cmo-result-label'),/font-size:\s*9\.75pt/);
    assert.match(rule('.cmo-result-label'),/font-weight:\s*500/);
    assert.match(rule('.cmo-result-description'),/font-weight:\s*normal/,
        'secondary descriptions remain visually subordinate to result titles');
    assert.match(rule('.cmo-window-title'),/font-weight:\s*500/);
});

test('a press on an Overview control dismisses the popup and still reaches that control', () => {
    const r=gridRuntime(), types=r.imports.gi.Clutter.EventType;
    const control=new r.Actor(), label=new r.Actor();
    control._overviewPassDismissClick=true;
    control.add_actor(label);
    let presses=0;
    control.connect('button-press-event',()=>{presses++; return true;});
    r.grid.openAppContextMenu(r.source._overviewApp,r.source); r.advance(0);
    assert.equal(r.controller.isOpen(),true);
    assert.equal(dispatch(r,label,types.BUTTON_PRESS),true,'handled by the control, not swallowed by the popup');
    assert.equal(presses,1,'the first click switches the view');
    assert.equal(r.controller.isOpen(),false);
    assert.equal(r.modalCount,0,'popup grab released before the control receives the press');
    // Launch surfaces keep the dismissal-only contract.
    const other=r.grid._buttons[1]; let actions=0;
    other.connect('button-press-event',()=>{actions++;});
    r.grid.openAppContextMenu(r.source._overviewApp,r.source); r.advance(0);
    assert.equal(dispatch(r,other,types.BUTTON_PRESS),true);
    assert.equal(actions,0);
    assert.equal(r.controller.isOpen(),false);
    r.advance(0);
    control.destroy(); r.finish();
});

test('closing the popup resyncs hover of the control under the pointer and of the source', () => {
    const r=gridRuntime(), types=r.imports.gi.Clutter.EventType;
    const control=new r.Actor(), synced=[];
    control.track_hover=true;
    control.sync_hover=()=>synced.push('control');
    r.source.track_hover=true;
    r.source.sync_hover=()=>synced.push('source');
    r.imports.gi.Clutter.PickMode={REACTIVE:1};
    r.shell.get_pointer=()=>[20,20,0];
    r.stage.get_actor_at_pos=()=>control;
    for (const close of ['escape','api']) {
        synced.length=0;
        r.grid.openAppContextMenu(r.source._overviewApp,r.source); r.advance(0);
        // While grabbed, crossing events never reached the control.
        assert.equal(synced.length,0);
        if (close==='escape') r.controller._menu.close(false); else r.controller.close(false);
        assert.ok(synced.includes('control'),'control under the pointer accepts the next click ('+close+')');
        assert.ok(synced.includes('source'),'the source tile drops its stale hover ('+close+')');
        r.advance(0);
    }
    control.destroy(); r.finish();
});

test('closing a menu gives the keyboard back to its application on Cinnamon 6.8', () => {
    const r=menuRuntime();
    const Manager=r.imports.ui.popupMenu.PopupMenuManager.prototype, native=Manager.addMenu;
    // 6.8 hides a menu that closes without animation before it reads the key
    // focus, and then "restores" the stage.
    Manager.addMenu=function(menu) {
        native.call(this,menu);
        menu.connect('open-state-changed',(_menu,open)=>{ if (!open) r.stage.set_key_focus(r.stage); });
    };
    try {
        r.stage.set_key_focus(r.source);
        assert.equal(r.controller.open(r.app,r.source),true); r.advance(0);
        assert.notEqual(r.stage.get_key_focus(),r.source);
        r.controller._menu.close(false);
        assert.equal(r.stage.get_key_focus(),r.source);
        r.advance(500);
    } finally { Manager.addMenu=native; }
    r.stage.set_key_focus(null);
    clean(r,r.controller,r.source);
});

test('the menu of a window looks like the menu of an application', () => {
    const r=createRuntime(), theme=r.modules.theme;
    const source=new r.Actor(), closed=[];
    const window=Object.assign(new r.Emitter(),{title:'Notes',minimized:false,get_maximized:()=>false,get_monitor:()=>0,
        is_on_all_workspaces:()=>false,get_workspace:()=>r.workspace});
    const menu=new (A.symbol(r,'WindowContextMenu'))(source,window,()=>closed.push(1));
    const card=new r.Actor(); theme.bind(card,'contextMenu');
    assert.equal(menu.actor.style,card.style,'the same surface in every desktop theme');
    assert.match(menu.actor.style_class,/overview-app-context-surface/);
    const row=new r.Actor(), hover=new r.Actor(); theme.bind(row,'viewButton'); theme.bind(hover,'viewButton','hover');
    const item=menu.itemMinimizeWindow;
    assert.equal(item.actor.style,row.style);
    item.emit('active-changed',true); assert.equal(item.actor.style,hover.style);
    item.emit('active-changed',false); assert.equal(item.actor.style,row.style);
    menu.destroy(); clean(r); [card,row,hover,source].forEach(actor=>actor.destroy());
});

console.log(`Theme and app-menu regressions: PASS (${passed} scenarios; simulated native contracts)`);
