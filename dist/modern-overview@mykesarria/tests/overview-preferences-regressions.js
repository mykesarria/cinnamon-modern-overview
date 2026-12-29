'use strict';
const assert = require('assert/strict');
const A = require('./access');
const {createRuntime} = require('./runtime-harness');
const {openWindows, configureWindows} = require('./fluidity-fixture');
function finish(r) { r.modules.extension.disable(); r.advance(2000); assert.equal(r.modalCount,0); assert.equal(r.timers.size,0); assert.deepEqual(r.errors,[]); }
{
 const r=createRuntime();r.modules.extension.enable();const c=r.modules.constants;
 assert.equal(c.preferences.openingTime,260);assert.equal(c.preferences.closingTime,240);assert.equal(c.preferences.privacy,false);
 const settings=r.extensionSettingsInstances.at(-1);
 assert.equal(c.preferences.blurLevel,4);
 settings.changeValue('overview-blur-level',99);assert.equal(c.preferences.blurLevel,10);
 settings.changeValue('overview-blur-level',NaN);assert.equal(c.preferences.blurLevel,4);
 settings.changeValue('overview-opening-time',400);settings.changeValue('overview-closing-time',300);
 assert.equal(c.MOTION.overviewWindowMove,400);assert.equal(c.MOTION.overviewWindowBackdropExit,320);
 settings.changeValue('overview-opening-time',NaN);assert.equal(c.preferences.openingTime,260);
 settings.changeValue('overview-closing-time',9999);assert.equal(c.preferences.closingTime,600);
 settings.changeValue('overview-opening-delay',200);r.main.overview.show();assert.equal(r.modalCount,0);
 r.advance(199);assert.equal(r.main.overview.visible,false);r.main.overview.hide();r.advance(1000);assert.equal(r.main.overview.visible,false);
 r.main.overview.show();r.advance(200);assert.equal(r.main.overview.visible,true);
 r.advance(1000);r.main.overview.hide();r.advance(1000);
 r.main.overview.show();finish(r); // pending opening must not outlive disable
}
{
 // The opening delay belongs to pointer activation; a key opens at once.
 const r=createRuntime({extensionSettings:{'overview-opening-delay':400}});r.modules.extension.enable();
 const C=r.imports.gi.Clutter;let event={type:()=>C.EventType.KEY_RELEASE,get_key_code:()=>133,get_state:()=>64};
 C.get_current_event=()=>event;
 r.main.overview.toggle();event=null;assert.equal(r.main.overview.visible,true,'keyboard is not delayed');
 r.advance(800);r.main.overview.hide();r.advance(1000);
 r.main.overview.toggle();assert.equal(r.main.overview.visible,false,'pointer activation waits');
 r.advance(400);assert.equal(r.main.overview.visible,true);
 r.advance(800);r.main.overview.hide();finish(r);
}
{
 const r=openWindows(2);r.advance(1000);const settings=r.extensionSettingsInstances.at(-1);
 const monitors=r.overview.workspacesView._workspaces.flatMap(w=>w._monitors);
 const clones=monitors.flatMap(m=>m._windows);
 assert.ok(clones.length>0);assert.ok(clones.every(c=>!c._privacyEffects.length));
 settings.changeValue('overview-privacy',true);assert.ok(clones.every(c=>c._privacyEffects.length===2&&c._privacyEffects.every(e=>c.actor.effects.includes(e))));
 const first=clones[0];const effect=first._privacyEffects[0];first.refreshClone(true);assert.equal(first._privacyEffects[0],effect);
 const initialStep=effect.uniforms.get('blur_step')[0];
 settings.changeValue('overview-blur-level',8);assert.equal(first._privacyEffects[0],effect);
 assert.equal(effect.uniforms.get('blur_step')[0],initialStep*2);
 settings.changeValue('overview-blur-level',4);
 effect.setDirection(true,800,400);const large=effect.uniforms.get('blur_step')[0];
 effect.setDirection(true,200,100);const small=effect.uniforms.get('blur_step')[0];
 assert.equal(large*800,small*200);
 const writes=effect.uniformWrites;effect.setDirection(true,200,100);assert.equal(effect.uniformWrites,writes);
 effect.vfunc_build_pipeline();assert.ok(effect.snippets[0].code.includes('texture2D'));
 settings.changeValue('overview-privacy',false);assert.ok(clones.every(c=>!c._privacyEffects.length));
 settings.changeValue('overview-animations',false);
 const flags=[];const callback=()=>{};
 const menu={open(a,c){flags.push([a,c]);},close(a,c){flags.push([a,c]);}};
 A.symbol(r, 'manageMenuAnimations')(menu);
 menu.open(true,callback);menu.close(true,callback);
 assert.deepEqual(flags,[[false,callback],[false,callback]]);
 // Native DND calls the actor directly, bypassing constants.ease.
 let complete=false;first.actor.ease({x:75,duration:250,delay:100,animationRequired:true,onComplete(){complete=true;}});
 r.advance(1);assert.equal(complete,true);assert.equal(first.actor.x,75);
 r.main.overview.hide();r.advance(1);assert.equal(r.main.overview.visible,false);r.stage.emit('after-paint');r.advance(0);assert.equal(r.modalCount,0);
 r.main.overview.show();r.advance(1);assert.equal(r.main.overview.animationInProgress,false);
 r.main.overview.showAppGrid();r.advance(1);assert.equal(r.overview._viewTransitionPending,false);
 r.main.overview.show();r.advance(1);
 settings.changeValue('overview-privacy',true);assert.ok(r.overview.workspacesView._workspaces.flatMap(w=>w._monitors).flatMap(m=>m._windows).every(c=>c._privacyEffects.length===2));
 r.main.overview.hide();r.advance(1000);finish(r);
}
{
 const r=createRuntime();r.modules.extension.enable();const settings=r.extensionSettingsInstances.at(-1);
 assert.equal(A.symbol(r, 'preferences').emptyOpeningTime,260);
 assert.equal(A.symbol(r, 'preferences').emptyClosingTime,210);
 settings.changeValue('overview-empty-opening-time',400);settings.changeValue('overview-empty-closing-time',300);
 r.main.overview.show();r.advance(399);assert.equal(r.main.overview.animationInProgress,true);
 r.advance(1);assert.equal(r.main.overview.animationInProgress,false);
 r.main.overview.hide();r.advance(299);assert.equal(r.main.overview.visible,true);
 r.advance(1);assert.equal(r.main.overview.visible,false);r.advance(1000);
 settings.changeValue('overview-empty-opening-time',600);settings.changeValue('overview-empty-closing-time',600);
 r.main.overview.showAppGrid();r.advance(260);assert.equal(r.main.overview.animationInProgress,false);
 r.main.overview.hide();r.advance(210);assert.equal(r.main.overview.visible,false);r.advance(1000);
 r.main.overview.show();r.advance(100);r.main.overview.hide();r.advance(50);r.main.overview.show();r.advance(1000);
 assert.equal(r.main.overview.visible,true);assert.equal(r.main.overview.animationInProgress,false);
 r.main.overview.hide();r.advance(1000);finish(r);
}
{
 const r=createRuntime();configureWindows(r,2,2);
 r.modules.extension.enable();const settings=r.extensionSettingsInstances.at(-1);
 assert.equal(A.symbol(r, 'preferences').lightweight,false);
 settings.changeValue('overview-lightweight',true);
 assert.equal(A.symbol(r, 'preferences').lightweight,true);
 r.main.overview.show();
 const overview=A.overview(r);
 const view=overview.workspacesView;
 assert.equal(view._workspaces[0].isDeferred(),false);
 assert.equal(view._workspaces[0]._monitors[0]._windows.length,1);
 assert.equal(view._workspaces[1].isDeferred(),true);
 assert.equal(view._workspaces[1]._monitors[0]._windows.length,0);
 const lightBackdrop=overview._backgroundShade.get_style()||'';
 assert.ok(lightBackdrop.includes('background-gradient-direction: none;'),lightBackdrop);
 assert.ok(!lightBackdrop.includes('box-shadow'),lightBackdrop);
 assert.match(overview._searchShadow.get_style(), /border-image: none/);
 r.advance(500);
 assert.equal(view._workspaces[1].isDeferred(),true);
 settings.changeValue('overview-lightweight',false);
 assert.ok((overview._backgroundShade.get_style()||'').includes('background-gradient-direction: vertical;'));
 r.main.overview.hide();r.advance(1000);
 settings.changeValue('overview-lightweight',true);
 r.main.overview.show();
 const viewBeforeShown=overview.workspacesView;
 assert.equal(viewBeforeShown._workspaces[1].isDeferred(),true);
 r.workspaceSet[1].activate();
 assert.equal(viewBeforeShown._workspaces[1].isDeferred(),false);
 assert.equal(viewBeforeShown._workspaces[1]._monitors[0]._windows.length,1);
 r.advance(1000);r.main.overview.hide();r.advance(1000);finish(r);
}
{
 const r=createRuntime();
 configureWindows(r,2,1);
 r.modules.extension.enable();
 const settings=r.extensionSettingsInstances.at(-1);
 const overview=A.overview(r);
 const clones=()=>overview.workspacesView.getActiveWorkspace()._monitors[0]._windows;
 const symbolic=()=>clones().every(c=>c.actor.background_color && c.actor.get_children().every(a=>!a.visible));
 const real=()=>clones().every(c=>!c.actor.background_color && c.actor.get_children().some(a=>a.visible));
 assert.equal(A.symbol(r, 'preferences').livePreviews,true);
 settings.changeValue('overview-live-previews',false);
 overview.show();
 assert.ok(real(),'motion setting only affects Lightweight mode');
 r.advance(500);overview.hide();r.advance(1000);
 settings.changeValue('overview-lightweight',true);
 settings.changeValue('overview-privacy',true);
 overview.show();
 assert.ok(symbolic());
 const clone=clones()[0];
 assert.ok(clone._privacyEffects.every(e=>!e.enabled));
 clone.refreshClone(true);
 assert.ok(symbolic(),'a resized preview stays symbolic during motion');
 r.advance(500);
 assert.ok(real());
 assert.ok(clone._privacyEffects.every(e=>e.enabled));
 overview.hide();
 assert.ok(symbolic());
 r.advance(100);overview.show();r.advance(500);
 assert.ok(real(),'reopening an interrupted exit restores real previews at settle');
 settings.changeValue('overview-live-previews',true);
 overview.hide();
 assert.ok(real());
 finish(r);
}
console.log('PASS: Overview timing, delay cancellation, local animation policy and privacy lifecycle');
