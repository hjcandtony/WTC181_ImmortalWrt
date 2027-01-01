'use strict';
'require view';
'require dom';
'require ui';

// FIX36/38: 自研「连接详情」页 —— 按设备查看当前实时连接（conntrack）。
// 显示协议、源地址/端口、目的地址、域名（DNS 查询日志映射）、目的端口、
// 累计上行/下行、连接状态；支持自动刷新、清除所选设备的连接；
// FIX38: 所有列可点击表头排序（升序/降序切换）+ 关键词/源地址/目的地址/
// 域名/端口/协议 过滤（纯前端，自动刷新时保留排序与过滤条件）。

var SERVICE_BY_PORT = {
	'20': 'FTP', '21': 'FTP', '22': 'SSH', '23': 'Telnet', '25': 'SMTP',
	'53': 'DNS', '67': 'DHCP', '68': 'DHCP', '80': 'HTTP', '110': 'POP3',
	'123': 'NTP', '139': 'NetBIOS', '143': 'IMAP', '161': 'SNMP', '389': 'LDAP',
	'443': 'HTTPS', '445': 'SMB', '465': 'SMTPS', '514': 'Syslog', '587': 'SMTP',
	'631': 'IPP', '853': 'DoT', '993': 'IMAPS', '995': 'POP3S', '1194': 'OpenVPN',
	'1883': 'MQTT', '3389': 'RDP', '3478': 'STUN', '5222': 'XMPP',
	'5228': 'Google', '5229': 'Google', '5230': 'Google', '5353': 'mDNS',
	'8080': 'HTTP-Alt', '8443': 'HTTPS-Alt', '14000': 'QQ'
};

var STATE_ZH = {
	'ESTABLISHED': '已连接',
	'SYN_SENT': '正在连接',
	'SYN_RECV': '半连接',
	'FIN_WAIT': '关闭等待',
	'CLOSE_WAIT': '等待关闭',
	'TIME_WAIT': '等待回收',
	'LAST_ACK': '最后确认',
	'CLOSE': '已关闭',
	'UNREPLIED': '未回复',
	'CONNECTED': '已连接',
	'UNKNOWN': '未知'
};

function callConns(q) {
	return fetch(L.env.cgi_base + '/wtc181-conns?' + q, {
		credentials: 'same-origin',
		cache: 'no-store'
	}).then(function(r) {
		if (!r.ok) throw new Error('HTTP ' + r.status);
		return r.json();
	});
}

function fmtBytes(n) {
	n = Number(n) || 0;
	if (n < 1024) return n + ' B';
	var units = ['KB', 'MB', 'GB', 'TB'], i = -1;
	do { n /= 1024; i++; } while (n >= 1024 && i < units.length - 1);
	return n.toFixed(2) + ' ' + units[i];
}

function svcName(item) {
	var p = String(item.dport || '');
	return SERVICE_BY_PORT[p] || '其他';
}

function stateName(s) {
	return STATE_ZH[s] || s || '-';
}

function domainOf(it) {
	return (it.domain && it.domain !== '-' && it.domain !== '') ? String(it.domain) : '';
}

function ipToInt(ip) {
	var m = String(ip || '').match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
	if (!m) return null;
	var n = 0;
	for (var i = 1; i <= 4; i++) {
		var o = Number(m[i]);
		if (o > 255) return null;
		n = n * 256 + o;
	}
	return n;
}

// 列定义：所有列都可排序
var COLUMNS = [
	{ key: 'svc',    label: '服务（按端口）', type: 'str', get: function(it) { return svcName(it); } },
	{ key: 'proto',  label: '协议',           type: 'str', get: function(it) { return String(it.proto || '').toUpperCase(); } },
	{ key: 'src',    label: '源地址',         type: 'ip',  get: function(it) { return String(it.src || ''); } },
	{ key: 'sport',  label: '源端口',         type: 'num', get: function(it) { return Number(it.sport) || 0; } },
	{ key: 'dst',    label: '目的地址',       type: 'ip',  get: function(it) { return String(it.dst || ''); } },
	{ key: 'domain', label: '域名解析',       type: 'str', get: function(it) { return domainOf(it); } },
	{ key: 'dport',  label: '目的端口',       type: 'num', get: function(it) { return Number(it.dport) || 0; } },
	{ key: 'up',     label: '累计上行',       type: 'num', get: function(it) { return Number(it.up) || 0; } },
	{ key: 'down',   label: '累计下行',       type: 'num', get: function(it) { return Number(it.down) || 0; } },
	{ key: 'state',  label: '连接状态',       type: 'str', get: function(it) { return stateName(it.state); } }
];

var COL_BY_KEY = {};
COLUMNS.forEach(function(c) { COL_BY_KEY[c.key] = c; });

function compareVals(a, b, type) {
	if (type === 'num')
		return (Number(a) || 0) - (Number(b) || 0);
	if (type === 'ip') {
		var ia = ipToInt(a), ib = ipToInt(b);
		if (ia !== null && ib !== null) return ia - ib;
	}
	return String(a).localeCompare(String(b), 'zh-CN');
}

function notify(msg, isErr) {
	ui.addNotification(null, E('p', { 'class': isErr ? 'alert-message error' : 'alert-message' }, msg));
}

return view.extend({
	load: function() {
		return Promise.all([
			callConns('action=devices').catch(function() { return { items: [] }; }),
			callConns('action=status').catch(function() { return {}; })
		]);
	},

	render: function(data) {
		var devData = data[0] || {};
		var statusData = data[1] || {};
		var devices = (devData.items || []).slice();

		// ---- 排序 / 过滤状态（自动刷新不重置）----
		var rawItems = [];
		var sortKey = 'up';
		var sortDir = -1;			// -1 = 从大到小 / Z→A，1 = 从小到大 / A→Z
		var filters = { q: '', src: '', dst: '', domain: '', port: '', proto: '' };

		var selDev = E('select', { 'class': 'cbi-input-select', 'style': 'min-width:22em;' });
		function fillDevices(list, keep) {
			selDev.innerHTML = '';
			if (!list.length) {
				selDev.appendChild(E('option', { 'value': '' }, '未发现设备（无 DHCP 租约 / ARP 记录）'));
			}
			list.forEach(function(d) {
				var label = d.ip + (d.host ? ' · ' + d.host : '') + (d.mac ? ' · ' + d.mac : '');
				selDev.appendChild(E('option', { 'value': d.ip }, label));
			});
			if (keep && list.some(function(d) { return d.ip === keep; })) selDev.value = keep;
		}
		fillDevices(devices, '');

		var statusBox = E('p', { 'class': 'alert-message' }, '');
		var warnBox = E('p', { 'class': 'alert-message warning', 'style': 'display:none;' }, '');
		var infoLine = E('span', { 'style': 'margin-left:12px;' }, '');
		var countLine = E('span', { 'style': 'margin-left:8px;opacity:0.85;' }, '');

		var tbody = E('tbody');
		var arrowEls = {};

		function updateHeaderArrows() {
			COLUMNS.forEach(function(c) {
				var el = arrowEls[c.key];
				if (!el) return;
				if (c.key === sortKey)
					el.textContent = (sortDir > 0 ? ' ▲' : ' ▼');
				else
					el.textContent = ' ↕';
				el.style.opacity = (c.key === sortKey) ? '1' : '0.4';
			});
		}

		function toggleSort(key) {
			if (sortKey === key) {
				sortDir = -sortDir;
			} else {
				sortKey = key;
				// 数值列默认从大到小，文本/地址列默认升序
				sortDir = (COL_BY_KEY[key] && COL_BY_KEY[key].type === 'num') ? -1 : 1;
			}
			renderView();
		}

		var headerRow = E('tr', {}, COLUMNS.map(function(c) {
			var arrow = E('span', { 'style': 'margin-left:2px;font-size:0.85em;' }, '');
			arrowEls[c.key] = arrow;
			var th = E('th', {
				'style': 'cursor:pointer;user-select:none;white-space:nowrap;',
				'title': '点击按此列排序（再点一次切换升序/降序）'
			}, [ c.label, arrow ]);
			th.addEventListener('click', function() { toggleSort(c.key); });
			return th;
		}));

		var table = E('table', { 'class': 'table cbi-section-table', 'style': 'width:100%;' }, [
			E('thead', {}, headerRow),
			tbody
		]);

		var selInterval = E('select', { 'class': 'cbi-input-select' });
		[['5', '5 秒'], ['2', '2 秒'], ['10', '10 秒'], ['0', '关闭自动刷新']].forEach(function(o) {
			selInterval.appendChild(E('option', { 'value': o[0] }, o[1]));
		});
		selInterval.value = '5';

		var lastRefresh = E('span', { 'class': 'cbi-value-description' }, '');
		var busy = false;
		var timer = null;
		var root;

		// ---- 过滤控件 ----
		function mkInput(ph, key, widthEm) {
			var inp = E('input', {
				'type': 'text',
				'class': 'cbi-input-text',
				'placeholder': ph,
				'title': ph,
				'autocomplete': 'off',
				'spellcheck': 'false',
				'style': 'width:' + widthEm + 'em !important;min-width:0 !important;height:2.1em !important;line-height:2.1em;padding:0 .5em !important;margin:0 !important;'
			});
			inp.addEventListener('input', function() {
				filters[key] = inp.value.trim().toLowerCase();
				renderView();
			});
			return inp;
		}

		var inpQ = mkInput('关键词（域名/服务/端口）', 'q', 17);
		var inpSrc = mkInput('源地址', 'src', 10);
		var inpDst = mkInput('目的地址', 'dst', 10);
		var inpDomain = mkInput('域名', 'domain', 10);
		var inpPort = mkInput('端口', 'port', 6);
		var selProto = E('select', { 'class': 'cbi-input-select', 'style': 'width:7.5em !important;min-width:0 !important;height:2.1em !important;padding:0 .3em !important;margin:0 !important;' });
		[['', '全部协议'], ['TCP', 'TCP'], ['UDP', 'UDP']].forEach(function(o) {
			selProto.appendChild(E('option', { 'value': o[0] }, o[1]));
		});
		selProto.addEventListener('change', function() {
			filters.proto = selProto.value;
			renderView();
		});
		var btnResetFilter = E('button', { 'class': 'cbi-button cbi-button-neutral', 'type': 'button', 'style': 'margin:0;' }, '重置过滤');
		btnResetFilter.addEventListener('click', function() {
			inpQ.value = ''; inpSrc.value = ''; inpDst.value = ''; inpDomain.value = ''; inpPort.value = '';
			selProto.value = '';
			filters = { q: '', src: '', dst: '', domain: '', port: '', proto: '' };
			renderView();
		});

		var filterBar = E('div', {
			'style': 'display:flex !important;flex-wrap:wrap;gap:8px 10px;align-items:center;float:none;clear:both;width:100%;max-width:100%;margin:0 0 10px 0;'
		}, [
			inpQ, inpSrc, inpDst, inpDomain, inpPort, selProto, btnResetFilter, countLine
		]);

		// ---- 过滤 + 排序 ----
		function applyFilters(list) {
			var f = filters;
			return list.filter(function(it) {
				var svc = svcName(it);
				var proto = String(it.proto || '').toUpperCase();
				var src = String(it.src || '');
				var dst = String(it.dst || '');
				var dom = domainOf(it);
				var sp = String(it.sport || '');
				var dp = String(it.dport || '');
				var st = stateName(it.state);
				if (f.proto && proto !== f.proto) return false;
				if (f.src && src.toLowerCase().indexOf(f.src) < 0) return false;
				if (f.dst && dst.toLowerCase().indexOf(f.dst) < 0) return false;
				if (f.domain && dom.toLowerCase().indexOf(f.domain) < 0) return false;
				if (f.port && sp !== f.port && dp !== f.port) return false;
				if (f.q) {
					var hay = (svc + ' ' + proto + ' ' + src + ' ' + sp + ' ' + dst + ' ' + dom + ' ' + dp + ' ' + st).toLowerCase();
					if (hay.indexOf(f.q) < 0) return false;
				}
				return true;
			});
		}

		function sortList(list) {
			var col = COL_BY_KEY[sortKey];
			if (!col) return list;
			return list.slice().sort(function(a, b) {
				var r = compareVals(col.get(a), col.get(b), col.type);
				if (r === 0) {
					// 同值时用累计上行兜底，保证顺序稳定
					r = (Number(b.up) || 0) - (Number(a.up) || 0);
				}
				return sortDir > 0 ? r : -r;
			});
		}

		function renderView() {
			var list = applyFilters(rawItems);
			list = sortList(list);
			renderRows(list);
			updateHeaderArrows();
			if (!rawItems.length)
				dom.content(countLine, '');
			else
				dom.content(countLine, '显示 ' + list.length + ' / 共 ' + rawItems.length + ' 条');
		}

		function setStatus(extra) {
			var dev = selDev.value || '-';
			var st = statusData || {};
			var txt = '当前设备：' + dev + ' ｜ 选中连接数：' + extra + ' ｜ 全机连接表：' +
				(st.count >= 0 ? st.count : '未知') +
				' ｜ 字节计数：' + (st.acct ? '已开启' : '未开启') +
				' ｜ DNS 日志：' + (st.dnslog ? '已开启' : '未开启');
			dom.content(statusBox, txt);
			var warns = [];
			if (!st.binary) warns.push('未找到 conntrack 命令，无法读取连接表。');
			if (st.acct === false || st.acct === 0) warns.push('nf_conntrack_acct 未开启，上下行字节数会显示 0。');
			if (st.dnslog === false || st.dnslog === 0) warns.push('dnsmasq 查询日志未开启，「域名解析」列可能为空。');
			if (warns.length) {
				dom.content(warnBox, warns.join(' '));
				warnBox.style.display = '';
			} else {
				warnBox.style.display = 'none';
			}
		}

		function renderRows(items) {
			dom.content(tbody, []);
			if (!rawItems.length) {
				tbody.appendChild(E('tr', {}, E('td', { 'colspan': COLUMNS.length }, '当前没有连接（该设备可能空闲，或连接已结束）。')));
				return;
			}
			if (!items.length) {
				tbody.appendChild(E('tr', {}, E('td', { 'colspan': COLUMNS.length }, '没有符合过滤条件的连接，请调整条件或点「重置过滤」。')));
				return;
			}
			items.forEach(function(it) {
				tbody.appendChild(E('tr', {}, [
					E('td', {}, svcName(it)),
					E('td', {}, String(it.proto || '').toUpperCase()),
					E('td', {}, String(it.src || '')),
					E('td', {}, String(it.sport || '')),
					E('td', {}, String(it.dst || '')),
					E('td', {}, domainOf(it) || '-'),
					E('td', {}, String(it.dport || '')),
					E('td', {}, fmtBytes(it.up)),
					E('td', {}, fmtBytes(it.down)),
					E('td', {}, stateName(it.state))
				]));
			});
		}

		function loadConns(silent) {
			var ip = selDev.value;
			if (busy || !ip) return Promise.resolve();
			busy = true;
			return callConns('action=list&ip=' + encodeURIComponent(ip)).then(function(r) {
				if (!r || !r.ok) {
					if (!silent) notify('读取连接失败：' + ((r && r.msg) || 'unknown'), true);
					rawItems = [];
					renderView();
					setStatus(0);
					return;
				}
				rawItems = r.items || [];
				renderView();
				setStatus(r.total || 0);
				lastRefresh.textContent = '最后刷新：' + new Date().toLocaleTimeString();
			}).catch(function(err) {
				if (!silent) notify('请求失败：' + err.message, true);
			}).finally(function() {
				busy = false;
			});
		}

		function refreshDevices() {
			var keep = selDev.value;
			callConns('action=devices').then(function(r) {
				devices = (r && r.items) || [];
				fillDevices(devices, keep);
				if (!keep && selDev.value) loadConns(false);
			}).catch(function(err) {
				notify('获取设备列表失败：' + err.message, true);
			});
		}

		function refreshStatusOnly() {
			return callConns('action=status').then(function(r) {
				statusData = r || {};
			}).catch(function() {});
		}

		selDev.addEventListener('change', function() {
			rawItems = [];
			renderView();
			loadConns(false);
		});

		var btnRefresh = E('button', { 'class': 'cbi-button cbi-button-action' }, '刷新');
		btnRefresh.addEventListener('click', function() {
			refreshStatusOnly().then(function() { return loadConns(false); });
		});

		var btnDevices = E('button', { 'class': 'cbi-button' }, '刷新设备列表');
		btnDevices.addEventListener('click', refreshDevices);

		var btnClear = E('button', { 'class': 'cbi-button cbi-button-negative' }, '清除连接');
		btnClear.addEventListener('click', function() {
			var ip = selDev.value;
			if (!ip) return;
			if (!window.confirm('确定要清除设备 ' + ip + ' 的所有当前连接吗？\n这会立即中断该设备正在进行的网络连接，之后它会重新建立连接。')) return;
			callConns('action=clear&ip=' + encodeURIComponent(ip)).then(function(r) {
				notify((r && r.msg) || ((r && r.ok) ? '已清除' : '操作失败'), !(r && r.ok));
				loadConns(true);
			}).catch(function(err) {
				notify('请求失败：' + err.message, true);
			});
		});

		function tick() {
			if (!root || !document.body.contains(root)) {
				if (timer) { clearInterval(timer); timer = null; }
				return;
			}
			var sec = Number(selInterval.value) || 0;
			if (sec <= 0 || busy || !selDev.value) return;
			loadConns(true);
		}

		root = E('div', {}, [
			E('h2', {}, '连接详情'),
			E('div', { 'class': 'cbi-section' }, [
				statusBox,
				warnBox,
				E('p', { 'class': 'cbi-section-descr' },
					'按设备查看当前实时连接：协议、源端口、目的地址、域名（来自 dnsmasq 查询日志的最近解析结果）、目的端口、该连接累计上下行字节与状态。' +
					'数据来自内核 conntrack 连接跟踪表（需 nf_conntrack_acct 字节计数）；连接结束后条目即消失，历史总量请看「带宽监视器」（nlbwmon）。')
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, '查询设置'),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, '选择设备'),
					E('div', { 'class': 'cbi-value-field' }, [selDev, ' ', btnDevices, infoLine])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, '自动刷新'),
					E('div', { 'class': 'cbi-value-field' }, [selInterval, ' ', lastRefresh])
				]),
				E('div', { 'class': 'cbi-section-actions' }, [btnRefresh, ' ', btnClear])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, '当前连接'),
				filterBar,
				E('div', { 'style': 'overflow-x:auto;' }, [table])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, '说明'),
				E('ul', {}, [
					E('li', {}, '点击任意表头即可按该列排序：再点一次在「从小到大 / 从大到小」（文字与地址为 A→Z / Z→A）之间切换，表头右侧 ▲ 表示升序、▼ 表示降序、↕ 表示未排序。'),
					E('li', {}, '表格上方可按关键词（域名 / 服务 / 地址 / 端口 / 状态）、源地址、目的地址、域名、端口（匹配源端口或目的端口）和协议过滤；条件可叠加使用，过滤只影响当前页显示，不会改动路由器配置；自动刷新时会保留排序与过滤条件。'),
					E('li', {}, '只显示所选设备主动发起的 TCP / UDP 连接（出站连接）；外部主动连入的连接（如端口转发）不在列表内。'),
					E('li', {}, '「累计上行 / 下行」是该连接从建立到现在的字节数，连接断开后清零；不代表长期累计用量。'),
					E('li', {}, '「服务（按端口）」只是按常用端口号做的静态标注（443=HTTPS、14000=QQ 等），不是深度包识别（DPI），不能保证与实际应用一致。'),
					E('li', {}, '「域名解析」来自 dnsmasq 的 query log：只覆盖最近解析过、且仍留在系统日志缓冲区内的域名；同一 IP 对应多个域名时显示最近一次解析，CDN 可能显示到其中一个域名，IPv6 或日志已滚动时显示 “-”。'),
					E('li', {}, '点「清除连接」会删除该系统连接跟踪条目，立即断开所选设备的现有连接，设备通常会自动重连。')
				])
			])
		]);

		// initial load (async after DOM ready)
		setTimeout(function() {
			updateHeaderArrows();
			if (selDev.value) loadConns(false);
			else setStatus(0);
			timer = setInterval(tick, 1000);
		}, 0);

		return root;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
