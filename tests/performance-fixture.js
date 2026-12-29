'use strict';
const { createRuntime } = require('./runtime-harness');
const A = require('./access');

function openCatalog(count = 600, root, configure = () => {}) {
    const r = createRuntime({ root });
    const entries = Array.from({ length: count }, (_, index) => {
        const name = index === 0 ? 'Firefox' : 'Application ' + String(index).padStart(4, '0');
        return { ...A.symbol(r, '_buildAppSearchMetadata')(name, '', '', name + '.desktop'),
            app: { get_name: () => name, get_n_windows: () => 0, activate() {} } };
    });
    A.owner(r, 'getAppCatalog').getAppCatalog = () => entries;
    configure(r);
    const grid = A.symbol(r, 'AppGrid').prototype;
    const setWidth = grid.setAvailWidth;
    grid.setAvailWidth = function(width) {
        this._scrollView.get_vscroll_bar().get_adjustment().page_size = this.actor.height;
        return setWidth.call(this, width);
    };
    r.modules.extension.enable(); r.main.overview.toggle(); r.advance(600);
    const overview = A.overview(r);
    return Object.assign(r, { overview, entries,
        finish() { r.modules.extension.disable(); r.advance(1000); while (r.io.length) r.io.shift()(); }
    });
}
module.exports = { openCatalog };
