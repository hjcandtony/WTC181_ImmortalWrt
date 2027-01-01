'use strict';
'require view';
'require dom';
'require ui';

var PORTS = ['wan', 'lan1', 'lan2', 'lan3'];
var TARGETS = ['lan1', 'lan2', 'lan3'];
var DIRECTIONS = [
	['both', '双向（接收 + 发送）'],
	['rx', '仅接收（RX，进入源口）'],
	['tx', '仅发送（TX，离开源口）']
];

function callPortMirror(q) {
	return fetch(L.env.cgi_base + '/wtc181-portmirror?' + q, { credentials: 'same-origin' }).then(function(r) {
		return r.json();
	});
}

function portName(p) {
	return p === 'wan' ? 'WAN' : String(p || '').toUpperCase();
}

function dirName(d) {
	if (d === 'rx') return '仅接收';
	if (d === 'tx') return '仅发送';
	return '双向';
}

function modeName(m) {
	if (m === 'hardware') return '硬件交换芯片镜像（CPU 几乎无压力）';
	if (m === 'software') return '软件镜像（占用 CPU；抓不到 LAN 口之间纯二层互转）';
	return '';
}

function notifyMirror(msg, isErr) {
	ui.addNotification(null, E('p', { 'class': isErr ? 'alert-message error' : 'alert-message' }, msg));
}

return view.extend({
	load: function() {
		return callPortMirror('action=status');
	},

	render: function(st) {
		st = st || {};

		var statusBox = E('p', { 'class': 'alert-message' }, '');
		function refreshStatus(s) {
			s = s || {};
			if (s.active == 1) {
				dom.content(statusBox,
					'当前状态：已启用 ｜ 源端口：' + (s.active_source || s.source || '-') +
					' → 监控口：' + portName(s.active_target || s.target) +
					' ｜ 方向：' + dirName(s.active_direction || s.direction) +
					' ｜ 模式：' + modeName(s.mode));
			} else {
				dom.content(statusBox, '当前状态：未启用（所有网口按正常网络配置工作）');
			}
		}
		refreshStatus(st);

		var chkEnable = E('input', { 'type': 'checkbox' });
		if (st.enabled == 1) chkEnable.checked = true;

		var curSrc = String(st.source || 'wan').split(/[ ,]+/);
		var srcInputs = {};
		// FIX36/FIX38: never use <label> here (the Argon theme shifts checkbox
		// inputs inside labels onto a second line). Lay the four options out as
		// an evenly spaced grid; each cell is [checkbox][port name] on the same
		// line, left-aligned in its column so the row stays neatly aligned.
		var srcBox = E('div', {
			'style': 'display:grid !important;grid-template-columns:repeat(auto-fit,minmax(7.5em,1fr));gap:8px 12px;align-items:center;float:none;clear:both;width:100%;max-width:36em;line-height:1.8;'
		});
		PORTS.forEach(function(p) {
			var cb = E('input', {
				'type': 'checkbox',
				'id': 'wtc181-pm-src-' + p,
				'style': 'width:1rem !important;height:1rem !important;min-width:1rem !important;margin:0 !important;padding:0 !important;float:none !important;position:static !important;display:inline-block !important;vertical-align:middle;flex:0 0 auto;box-shadow:none;'
			});
			if (curSrc.indexOf(p) >= 0) cb.checked = true;
			srcInputs[p] = cb;
			var txt = p === 'wan' ? 'WAN（wan）' : portName(p) + '（' + p + '）';
			var item = E('span', {
				'style': 'display:flex !important;align-items:center;gap:8px;margin:0 !important;padding:0 !important;float:none !important;position:static !important;white-space:nowrap;font-weight:normal;cursor:pointer;user-select:none;'
			}, [
				cb,
				E('span', { 'style': 'display:inline-block;margin:0;padding:0;float:none;line-height:1.8;' }, txt)
			]);
			item.addEventListener('click', function(ev) {
				if (ev.target !== cb) cb.checked = !cb.checked;
			});
			srcBox.appendChild(item);
		});

		var selTarget = E('select', { 'class': 'cbi-input-select' });
		TARGETS.forEach(function(p) {
			selTarget.appendChild(E('option', { 'value': p },
				p === 'lan3' ? 'LAN3（lan3，推荐）' : portName(p) + '（' + p + '）'));
		});
		selTarget.value = TARGETS.indexOf(st.target) >= 0 ? st.target : 'lan3';

		var selDir = E('select', { 'class': 'cbi-input-select' });
		DIRECTIONS.forEach(function(d) {
			selDir.appendChild(E('option', { 'value': d[0] }, d[1]));
		});
		selDir.value = (st.direction === 'rx' || st.direction === 'tx') ? st.direction : 'both';

		function applySettings() {
			var enabled = chkEnable.checked ? 1 : 0;
			var srcs = PORTS.filter(function(p) { return srcInputs[p].checked; });
			var tgt = selTarget.value;
			var dir = selDir.value;
			if (enabled && srcs.length < 1) {
				notifyMirror('请至少勾选一个源端口', true);
				return;
			}
			if (srcs.indexOf(tgt) >= 0) {
				notifyMirror('监控端口不能同时出现在源端口中', true);
				return;
			}
			if (enabled && !window.confirm(
				'启用后监控端口 ' + portName(tgt) + ' 会被移出 LAN 桥，不能再当普通网口使用。\n' +
				'如果正在通过该端口管理路由器，连接会立即断开。\n\n确认继续？')) {
				return;
			}
			ui.showModal('正在应用…', [E('p', { 'class': 'spinning' }, '正在应用端口镜像设置…')]);
			callPortMirror('action=apply&enabled=' + enabled +
				'&source=' + encodeURIComponent(srcs.join(',')) +
				'&target=' + encodeURIComponent(tgt) +
				'&direction=' + encodeURIComponent(dir))
				.then(function(r) {
					ui.hideModal();
					notifyMirror((r && r.msg) ? r.msg : ((r && r.ok) ? '已生效' : '操作失败'), !(r && r.ok));
					if (r && r.ok) {
						callPortMirror('action=status').then(refreshStatus).catch(function() {});
					}
				})
				.catch(function(err) {
					ui.hideModal();
					notifyMirror('请求失败：' + err, true);
				});
		}

		function stopMirror() {
			ui.showModal('正在停止…', [E('p', { 'class': 'spinning' }, '正在停止端口镜像并恢复网络…')]);
			callPortMirror('action=stop').then(function(r) {
				ui.hideModal();
				notifyMirror((r && r.msg) ? r.msg : '已停止', !(r && r.ok));
				chkEnable.checked = false;
				callPortMirror('action=status').then(refreshStatus).catch(function() {});
			}).catch(function(err) {
				ui.hideModal();
				notifyMirror('请求失败：' + err, true);
			});
		}

		var btnApply = E('button', { 'class': 'cbi-button cbi-button-action important', 'style': 'margin-right:8px;' }, '保存并应用');
		btnApply.addEventListener('click', applySettings);
		var btnStop = E('button', { 'class': 'cbi-button cbi-button-negative', 'style': 'margin-right:8px;' }, '停止并恢复网络');
		btnStop.addEventListener('click', stopMirror);
		var btnRefresh = E('button', { 'class': 'cbi-button cbi-button-neutral' }, '刷新状态');
		btnRefresh.addEventListener('click', function() {
			callPortMirror('action=status').then(refreshStatus).catch(function(err) {
				notifyMirror('请求失败：' + err, true);
			});
		});

		return E('div', {}, [
			E('h2', {}, '端口镜像'),
			E('div', { 'class': 'cbi-section' }, [
				statusBox,
				E('p', { 'class': 'cbi-section-descr' },
					'把源端口的全部流量原样复制一份到指定监控口，监控口接抓包机（Wireshark / tcpdump）即可抓包审计。' +
					'基于 MT7530 交换芯片端口镜像：优先使用硬件镜像；内核不支持时自动降级为软件镜像。')
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, '镜像设置'),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, '启用端口镜像'),
					E('div', { 'class': 'cbi-value-field' }, [chkEnable])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, '源端口（可多选）'),
					E('div', { 'class': 'cbi-value-field' }, [srcBox])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, '监控端口（单选）'),
					E('div', { 'class': 'cbi-value-field' }, [
						selTarget, ' ',
						E('span', { 'class': 'cbi-value-description' }, '只能选 LAN 口，且不能是正在管理路由器的口')
					])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, '镜像方向'),
					E('div', { 'class': 'cbi-value-field' }, [selDir])
				]),
				E('div', { 'class': 'cbi-section-actions' }, [btnApply, btnStop, btnRefresh])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, '使用说明'),
				E('ul', {}, [
					E('li', {}, '抓外网流量：源端口只勾选 WAN 即可同时抓到上下行。'),
					E('li', {}, '监控口启用期间会从 br-lan 临时移出并保持 up，抓包机接该口不用配 IP / DHCP；停止后自动恢复回 LAN。'),
					E('li', {}, '同时勾选多个源端口会产生重复帧（同一帧可能被镜像多次）。'),
					E('li', {}, '内核 6.12（25.12 正式版）支持 MT7530 硬件镜像；6.6（24.10 LTS）无硬件支持时自动降级为软件镜像，占用 CPU 且抓不到 LAN 口之间的纯二层互转。'),
					E('li', {}, '镜像只按物理端口复制，不能按 IP / 应用筛选；开关与设置重启后自动恢复。'),
					E('li', {}, '如果之后改动过网络设置或重启过网络服务，监控口可能被重新加回 br-lan，请回到本页再点一次「保存并应用」。')
				])
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
