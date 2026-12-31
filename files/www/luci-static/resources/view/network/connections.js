'use strict';
'require view';
'require dom';
'require ui';

// FIX36: 自研「连接详情」页 —— 按设备查看当前实时连接（conntrack）。
// 显示协议、源地址/端口、目的地址、域名（DNS 查询日志映射）、目的端口、
// 累计上行/下行、连接状态；支持自动刷新与清除所选设备的连接。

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
		var self = this;
		var devData = data[0] || {};
		var statusData = data[1] || {};
		var devices = (devData.items || []).slice();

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

		var tbody = E('tbody');
		var table = E('table', { 'class': 'table cbi-section-table', 'style': 'width:100%;' }, [
			E('thead', {}, E('tr', {}, [
				E('th', {}, '服务（按端口）'),
				E('th', {}, '协议'),
				E('th', {}, '源地址'),
				E('th', {}, '源端口'),
				E('th', {}, '目的地址'),
				E('th', {}, '域名解析'),
				E('th', {}, '目的端口'),
				E('th', {}, '累计上行'),
				E('th', {}, '累计下行'),
				E('th', {}, '连接状态')
			])),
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
			if (!items.length) {
				tbody.appendChild(E('tr', {}, E('td', { 'colspan': 10 }, '当前没有连接（该设备可能空闲，或连接已结束）。')));
				return;
			}
			items.forEach(function(it) {
				tbody.appendChild(E('tr', {}, [
					E('td', {}, svcName(it)),
					E('td', {}, String(it.proto || '').toUpperCase()),
					E('td', {}, String(it.src || '')),
					E('td', {}, String(it.sport || '')),
					E('td', {}, String(it.dst || '')),
					E('td', {}, it.domain && it.domain !== '-' ? String(it.domain) : '-'),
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
					renderRows([]);
					setStatus(0);
					return;
				}
				renderRows(r.items || []);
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
				E('div', { 'style': 'overflow-x:auto;' }, [table])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, '说明'),
				E('ul', {}, [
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
