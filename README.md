# WTC181 定制固件（ImmortalWrt）— fix39

> fix39 变更（恢复出厂清密码 + 开机/长按 RESET 重置 + 动态域名 DDNS）：
> - **恢复出厂会清掉登录密码**：此前出厂快照只保存 `/etc/config`，恢复后 `root` 密码仍保留，忘记密码就进不去。现在编译期在 `include/rootfs.mk` 的 `prepare_rootfs` 钩子里同时把出厂 `/etc/shadow`（`root::` 空密码）快照到 `/usr/share/wtc181-factory/etc/shadow`（0600）；恢复脚本还原 shadow 并额外执行 `passwd -d root`，同时删除 `/etc/dropbear/authorized_keys` 和 `/root/.ssh/authorized_keys`。Web 登录与 SSH 均回到出厂空密码（SSH 需先设密码才能登录）。
> - **硬件 RESET 按键恢复出厂（含开机按住）**：上游 `/etc/rc.button/reset` 把长按 5 秒恢复出厂绑定在 `/overlay` 挂载上，而本固件是 UBIFS 单卷、没有 `/overlay`，所以长按 RESET 完全无效，且 `factoryreset -y` / `firstboot -r` 也无法重置 UBIFS。现新增 `files/etc/rc.button/reset` 覆盖脚本（无 overlay 依赖）：短按（<1 秒）重启；按住 ≥5 秒（运行中按住，或开机时一直按住，gpio-keys 探测到后 procd 调度 5 秒 timeout）调用 `/usr/bin/wtc181-factory-reset -y`，还原全部配置与密码后自动重启；用 `/tmp/.wtc181-reset-in-progress` 防止 timeout 与 released 重复触发。
> - **新增动态域名（DDNS）Web 功能**：编译进 `ddns-scripts`（自动带入 `ddns-scripts-services`，内含 `3322.org`/f3322、oray 花生壳、duckdns、no-ip、dynv6 等近百个服务商）、`luci-app-ddns`（菜单「服务 → 动态 DNS」，可图形化新增/编辑服务商、域名、用户名密码、IP 来源、更新周期并立即更新）、`curl`（HTTPS 更新）及 `ddns-scripts-aliyun`、`ddns-scripts-dnspod-v3`、`ddns-scripts-cloudflare` 三个常用 API 扩展包；默认不启用，配置后才运行。
> - 缓存标记升为 `wtc181-<构建时间戳>-r39-<r3g|wtc181mod>`；编译校验新增出厂 shadow 快照、RESET 按钮脚本、DDNS 包与菜单等检查。不增加 SNMP。
>
> fix38 变更（修浏览器缓存导致新页面/新恢复出厂逻辑不生效 + 页面增强）：
> - **根因：浏览器还在跑旧版页面 JS**。Argon 主题的 `header.ut` 用 `luci.js?v={{ version.luciversion }}` 加载 `luci.js`，这个版本号只随 LuCI 提交变化，我们多次重编都不变，于是浏览器一直复用旧 `luci.js`（里面带的是旧构建标记），视图模块也继续按旧 `?v=` 取缓存里的旧 `portmirror.js` / `flash.js`：端口镜像仍是旧 `<label>` 排版（复选框被挤到下一行），恢复出厂仍是旧的 `fs.exec('/usr/bin/wtc181-factory-reset')`（被 rpcd 权限拒绝，点了没反应）。现编译时把主题 header 的 `luci.js` / `cbi.js` 脚本地址改写为带本次构建标记（`?v=wtc181-<时间戳>-r38-<布局>`），刷入新固件后浏览器自动请求全新 JS，以后不需要手动清缓存。
> - **端口镜像「源端口（可多选）」对齐**：改为等分网格布局，每个选项是「复选框 + 端口名」同一行，WAN / LAN1 / LAN2 / LAN3 对齐成一行，窄屏自动换行；仍不使用 `<label>`，不受 Argon 主题 label 样式影响。
> - **连接详情页增强**：① 所有表头可点击排序——点一次按该列排序，再点切换升序/降序；数值列（端口、累计上行/下行）按数值大小，IP 地址按网段数值，文字按字母/拼音；表头右侧 ▲ 升序、▼ 降序、↕ 未排序。② 新增过滤栏：关键词（域名/服务/地址/端口/状态）、源地址、目的地址、域名、端口（匹配源端口或目的端口）、协议（全部/TCP/UDP）、重置过滤，并显示「显示 X / 共 Y 条」；条件可叠加，自动刷新时保留排序与过滤条件。
> - 缓存标记升为 `wtc181-<构建时间戳>-r38-<r3g|wtc181mod>`；编译校验新增「rootfs 内主题 header 必须带本次构建标记」。
>
> fix37 修正（fix36 编译成功但 Verify artifacts 误报）：
> - fix36 的 `Verify artifacts` 用 `grep 'wtc181-index'` 去匹配 `/www/cgi-bin/wtc181-index` 的文件内容，但该 CGI 内容只有 302 跳转头和 `/cgi-bin/luci/`，并不含 `wtc181-index` 字样，于是误报 `ERROR: index CGI wrong content`（固件本身已编译完成）。现改为校验 `Status: 302 Found` 与 `Location: /cgi-bin/luci/` 两行真实内容；`scripts/verify.sh` 同步加入同一校验。
> - 缓存标记升为 `wtc181-<构建时间戳>-r37-<r3g|wtc181mod>`；功能与 fix36 完全一致（端口镜像错位修复、恢复出厂修复、根路径 no-store 跳转、连接详情 + 域名解析）。
>
> fix36 变更（修 bug + 新增自研连接详情/域名解析）：
> - **修复端口镜像页面错位**：`网络 → 端口镜像`「源端口（可多选）」的 WAN/LAN1/LAN2/LAN3 复选框被 Argon 主题的 label 样式挤到第二行并与下一行重叠；改为不依赖 `<label>` 的弹性布局并加内联优先级，四个端口一行对齐显示。
> - **修复恢复出厂设置无效**：
>   - 原因：LuCI 的 flash 视图只被 rpcd 放行 `/sbin/firstboot -r -y` 等上游命令，原按钮直接 `fs.exec('/usr/bin/wtc181-factory-reset -y')` 被 ACL 拒绝，界面一直转圈不生效。现改为调用 CGI `/cgi-bin/wtc181-factory-reset`（uhttpd 以 root 执行），先返回结果再执行恢复脚本。
>   - 同时修掉原恢复脚本只恢复 `files/etc/config`（7 个文件）会删掉 dhcp/firewall/dropbear/uhttpd 等配置的隐患：编译期在 `include/rootfs.mk` 的 `prepare_rootfs` 钩子里，把「包默认配置 + files/ 覆盖」之后的完整 `/etc/config` 打成出厂快照 `/usr/share/wtc181-factory/etc/config`；恢复时整目录还原，并重新应用 compat 1.1、zram 默认值、CST-8 时区、dnsmasq 查询日志与各开机服务。
> - **修复 192.168.1.1 总跳 `/cgi-bin/luci/`、换设备需清缓存**：根路径改由 CGI `/cgi-bin/wtc181-index` 返回 `302 → /cgi-bin/luci/` 且带 `Cache-Control: no-store`，不再让浏览器缓存旧的静态 `index.html` 跳转；uhttpd `index_page` 由 98 默认脚本和 `wtc181-version` 开机自动补齐（升级保留配置也生效）。
> - **新增自研「网络 → 连接详情」页面 + 域名解析**：
>   - 选择设备（来自 DHCP 租约 + ARP 表），实时列出该设备主动发起的 TCP/UDP 连接：服务（按端口静态标注）、协议、源地址/端口、目的地址、**域名解析**、目的端口、累计上行/下行、连接状态；支持 2/5/10 秒自动刷新与「清除连接」。
>   - 数据来自 fix34/35 已有的内核 conntrack 表（`nf_conntrack_acct=1` 计字节）；**域名解析**通过开启 dnsmasq 查询日志（`dhcp.@dnsmasq[0].logqueries=1`，98 脚本与 `wtc181-version` 自动设置），CGI 从 `logread` 的 `reply/cached <域名> is <IP>` 生成 IP→域名映射并显示在「域名解析」列；无 DPI，不显示精确应用名，日志滚动后旧域名显示 `-`。
> - 缓存标记升为 `wtc181-<构建时间戳>-r36-<r3g|wtc181mod>`；编译后强制校验新增 CGI、页面、菜单/ACL、出厂完整配置快照（uhttpd/dhcp/firewall/dropbear 等）与关键内容。
>
> fix35 修正（fix34 编译后校验报错）：
> - `tc-full` 包实际安装的是单个可执行文件 `/usr/libexec/tc-full`，不是 `/usr/libexec/tc-full/tc`；修正 `scripts/verify.sh` 与 `.github/workflows/build.yml` 中的路径校验，避免 “compiled rootfs lacks usr/libexec/tc-full/tc” 误报。
> - 端口镜像脚本优先直接调用 `/usr/libexec/tc-full`（其次 `/usr/libexec/tc-tiny`，再退回 `tc` / `/sbin/tc`），不再依赖 `/sbin/tc` 符号链接；开机恢复与 Web 应用更稳。
> - 缓存标记升为 `wtc181-<构建时间戳>-r35-<r3g|wtc181mod>`。功能与 fix34 一致（端口镜像 + nlbwmon/conntrack，无 PassWall）。
>
> fix34 变更（端口镜像 + 运维统计/排查 + 删除 PassWall）：
> - **端口镜像**：新增 Web 页面「网络 → 端口镜像」，可勾选启用、源端口（wan / lan1 / lan2 / lan3 可多选）、监控口（lan1~lan3 单选，默认 lan3）、方向（双向 / 仅接收 / 仅发送），点「保存并应用」立即生效，重启自动恢复；默认关闭。基于 MT7530 交换芯片端口镜像：25.12（Linux 6.12）走硬件镜像，24.10（Linux 6.6）无硬件 offload 时自动降级为软件镜像。启用期间监控口会临时移出 br-lan 并保持 up，抓包机接该口即可用 Wireshark 抓全部复制流量；停止后自动恢复回 LAN。新增 `tc-full`、`kmod-sched-core`（含 `sch_ingress` / `cls_matchall` / `act_mirred`）与 `ip-tiny`。
> - **流量统计与连接排查**：内置 `nlbwmon` + `luci-app-nlbwmon`（Web 页面按内网 IP / 协议 / 端口统计上下行历史，默认数据库在内存盘 `/var/lib/nlbwmon`，重启清零）与 `conntrack` 命令行工具（SSH：`conntrack -L` 看当前连接、`conntrack -E` 看事件流、`conntrack -S` 看统计）；新增开机脚本自动打开 `nf_conntrack_acct` 记账，nlbwmon 才能统计到字节数。
> - **删除 PassWall**：移除 `luci-app-passwall`、`kmod-nf-socket`、`kmod-nft-socket`、`kmod-nf-tproxy`、`kmod-nft-tproxy`、`ip-full`，`ip` 恢复为轻量 `ip-tiny`；升级时自动清理残留的 `/etc/config/passwall*`；VPN（WireGuard / OpenVPN / IPsec）不受影响。
> - 缓存标记升为 `wtc181-<构建时间戳>-r34-<r3g|wtc181mod>`，编译前/后增加新功能包、文件、内核模块与 PassWall 已移除的硬校验。
>
> fix33 新增（固件文件名与系统版本号区分 Breed 布局）：
> - 编译产物文件名带布局后缀：小米r3g → `...-breed-r3g.bin` / `...-sysupgrade-r3g.bin`；wtc181魔改 → `...-breed-wtc181mod.bin` / `...-sysupgrade-wtc181mod.bin`。Artifact 名与 Release Tag 同步带后缀。
> - 系统版本号也带布局名称：Web「系统 → 概览」显示 `WTC181 ImmortalWrt / LuCI <版本>~<编译日期>-小米r3g` 或 `~<编译日期>-wtc181魔改`；`/etc/openwrt_release` 的 `DISTRIB_DESCRIPTION` / `DISTRIB_RELEASE`、登录横幅与 `/etc/wtc181-breed` 同步区分；缓存标记升为 `wtc181-<构建时间戳>-r33-<r3g|wtc181mod>`。
> - 编译后校验文件名、缓存标记、布局文件与概览版本均一致。
>
> fix32 新增（工作流可选 Breed 布局）：
> - 工作流 `workflow_dispatch` 新增下拉 `breed_layout`，两个选项：**小米r3g**（默认）与 **wtc181魔改**。
>   - `小米r3g`：对应 `breed-mt7621-r3g.bin`，固件从 `0x200000` 引导，静态分区 `kernel@0x200000(4M)` + `ubi@0x600000`。
>   - `wtc181魔改`：对应 WTC181 魔改 Breed（Web 中选 `WTC181 OpenWrt (4M)`），固件从 `0x580000` 引导，静态分区 `kernel@0x580000(4M)` + `ubi@0x980000`。
> - 两种布局编出的 `breed.bin` 均为 `[uImage 4M][UBI]` 结构，`bootargs` 与 `platform.sh` 按分区名定位，系统内 `sysupgrade.bin` 升级照常保留配置；**两种布局的固件不能交叉刷**，换 Breed 需用对应选项重新编译。
> - 缓存标记升为 `wtc181-<构建时间戳>-r32`，编译前/后校验 DTS 分区地址与所选布局一致，Release 标题/说明标注布局名称。
>
> fix31 修正（zram 的 busybox 配置校验）：
> - 移除 `diffconfig.sysupgrade` 中 5 行无效的 `CONFIG_BUSYBOX_CONFIG_*`（未开启 `BUSYBOX_CUSTOM` 时这些符号不会进入 `.config`，会触发 Generate config 阶段误报丢失）；改为校验上游 `Config-defaults.in` 中默认已开启的 `MKSWAP / SWAPON / SWAPOFF / FEATURE_SWAPON_DISCARD / FEATURE_SWAPON_PRI`。zram 功能与默认值不变。
> - 缓存标记升为 `wtc181-<构建时间戳>-r31`。
>
> fix30 新增（zram + PassWall，其中 PassWall 已在 fix34 移除）：
> - **zram 压缩内存**：内置 `kmod-zram` + `zram-swap`，开机自动建立 RAM 内的压缩 swap（不写 NAND，不影响闪存寿命），缓解 115MB 内存下的 OOM。出厂默认 32 MiB、`lzo-rle`、优先级 100，`vm.swappiness=30`；均可通过 UCI（`system.@system[0].zram_*`）修改或用 `/etc/init.d/zram disable` 关闭。
> - **PassWall**：内置 `luci-app-passwall` 及所需内核模块（`kmod-nf-socket` / `kmod-nft-socket` / `kmod-nf-tproxy` / `kmod-nft-tproxy`）与 `ip-full`，默认关闭（与现有 VPN 一致），在 Web「服务 → PassWall」按需启用。因 mipsel 默认拉 Rust 客户端需交叉编译 Rust，已显式关闭该可选组件（其余代理核心仍可在 LuCI 选择）。
> - 缓存标记升为 `wtc181-<构建时间戳>-r30`，编译前/后强制校验 zram 与 PassWall 相关文件、内核模块及 sysctl 均进入镜像。
>
> fix29 修正（正式版 802.1Q VLAN 校验）：
> - 官方正式版 `v25.12.2 / v24.10.7` 内核已内置 `CONFIG_VLAN_8021Q=y`，不再提供 `kmod-8021q` 独立包；从功能硬校验与 `diffconfig.sysupgrade` 中移除该包，改为校验对应内核配置里的 `CONFIG_VLAN_8021Q=y`，确保 VLAN / 单臂路由功能仍然具备。
> - 缓存标记升为 `wtc181-<构建时间戳>-r29`。
>
> fix28 修正：
> - 修复正式版功能校验的 grep 表达式：`$sym` 已含 `=y`，原脚本又拼了一次 `=y$` 导致 `CONFIG_PACKAGE_luci=y` 明明已选中却误报丢失；改为 `grep -qFx "$sym"` 整行精确匹配。
> - 修复 feeds 数量下限：`v24.10.7` 官方只有 4 个 feeds，原校验写死至少 5 个会误拦第二个正式版选项；改为至少 4 个。
> - 缓存标记升为 `wtc181-<构建时间戳>-r29`。
>
> fix27 变更（全部为官方正式版，无 SNAPSHOT / 滚动分支）：
> 1. **工作流内核选项只保留正式版**：`v25.12.2 (Linux 6.12.103, stable)`（默认，即要求的 6.12.103 正式版）与 `v24.10.7 (Linux 6.6.159, stable LTS)`；移除会重启的 `openwrt-23.05 / Linux 5.15`，也移除 master / openwrt-25.12 / openwrt-24.10 滚动 SNAPSHOT 分支（解决 25.12 SNAPSHOT 的 apk 问题）。feeds 全部锁定官方正式版固定提交，编译前硬校验版本号与 feeds 均非 SNAPSHOT。
> 2. **工作流新增 LAN MAC 输入**：`lan_mac`（默认 `00:0C:43:26:46:79`），编译期直接替换 DTS 的 gmac0 `mac-address`，LAN 口 MAC 不再固定。
> 3. **修复双频合一「统一 WiFi 密码」不生效**：出厂为开放 WiFi（`encryption none`），原逻辑把密码丢弃；现在填写统一密码会自动把 2.4G/5G 升级为 WPA2-PSK（`psk2`）并同步密码，密码留空表示不改密码；关闭双频合一仍无损恢复各自原来的名称/加密/密码。
> 4. **「备份与更新」页新增「恢复出厂设置」**：UBIFS 单卷没有 squashfs `/rom`，原厂 `firstboot` 按钮不会出现；现在编译期内置出厂配置副本，点按钮调用恢复脚本清空 `/etc/config` 并还原出厂默认、重设 compat 1.1 与 TZ 后重启。
> 5. 缓存标记改为 `wtc181-<构建时间戳>-r29`，概览页版本仍为 `WTC181 ImmortalWrt / LuCI <版本>~<编译日期>`（看日期知新旧，无 vX.Y）。
> 沿用编译后强制校验：定制文件、统一设置与密码、恢复出厂、8192、wtc181 升级分支、compat 1.1、缓存标记、编译日期版本缺任意一项直接编译失败。

## 适用机型
- TP-Link WTC181（及同硬件的中国联通 WUC181）
- 其他型号请勿刷入

## 固件功能
- **LuCI 中文管理界面**，默认 Argon 主题，可切换；全部来自官方正式版 pinned feeds
- **配置持久化**：改设置、重启不丢；NAND 坏块自动跳过（UBI 自愈）
- **系统内升级**：保留配置、不报兼容错误；不同正式版内核之间可直接互升，无需进 Breed
- **WiFi 6**：2.4G + 5G 双频，出厂无密码，进 Web 自行设置
- **双频合一开关**（Web 无线页一键开/关）：开启后两个频段用同一个 WiFi 名称与密码，支持 5G 的设备会优先连 5G；开启状态下可在同一面板统一修改名称/密码（首次填密码会自动启用 WPA2）；关闭即无损恢复成原来的两个独立 WiFi（名称、加密与密码各自还原）
- **配置快照**（Web「备份与更新」页）：初始化基线 / 创建 / 恢复 / 删除，可设上限与跨升级保留
- **恢复出厂设置**（Web「系统 → 备份与更新」页）：一键还原固件出厂配置并重启，UBIFS 固件可用
- **硬件 RESET 键重置**：按住 RESET ≥5 秒（包括开机时按住）恢复出厂并清空登录密码；短按重启
- **动态域名 DDNS**（Web「服务 → 动态 DNS」）：内置 3322.org（f3322）、花生壳、阿里云、DNSPod、Cloudflare、DuckDNS 等，Web 配置域名/账号后自动更新公网 IP
- **VPN**：WireGuard / OpenVPN / IPsec 已内置，默认关闭，用时在 Web 开启
- **端口镜像**（Web「网络 → 端口镜像」）：把源端口全部流量复制到指定监控口，供外接抓包机审计；默认关闭，支持 25.12 硬件镜像 / 24.10 软件镜像回退
- **流量统计与连接排查**：`nlbwmon` + LuCI 页面按内网 IP / 协议统计上下行历史；Web「网络 → 连接详情」按设备查看实时连接（目的地址、域名解析、端口、累计上下行、状态，自动刷新、可清除连接）；SSH 下 `conntrack -L / -E / -S` 也可用
- **VLAN / 单臂路由**（802.1Q）、**PPPoE 拨号**
- **中国本地化**：时区 CST-8、NTP 阿里+腾讯、国家码 CN
- **双色电源灯**：红灯闪=正在联网，绿灯亮=外网正常，红灯常亮=断网
- **内存优化**：`vm.min_free_kbytes=8192`、`zram` 压缩 swap（默认 32 MiB / `lzo-rle`，`vm.swappiness=30`，UCI 可改）

## 刷机
1. 首次刷机 / 救砖：用 Breed 刷 `*-breed.bin`（覆盖配置）。
2. 日常升级：系统「备份与更新」页上传 `*-sysupgrade.bin`，勾选保留配置；大文件建议先 SSH 传到 `/root` 再执行 `sysupgrade`。
3. 两个固件通道不同，勿混用：Breed 只刷 breed.bin，系统内只刷 sysupgrade.bin。

## GitHub 编译（工作流）
- 仓库 Actions → 运行 `Build WTC181 ImmortalWrt` → 下拉选择正式版：`v25.12.2 (Linux 6.12.103, stable)` 或 `v24.10.7 (Linux 6.6.159, stable LTS)`；`breed_layout` 按实际 Breed 选 **小米r3g**（默认）或 **wtc181魔改**；填好 LAN MAC、2.4G/5G MAC 后运行。
- 编译成功会自动建一个 Release（标题含正式版号、内核、编译日期），在仓库右侧 **Releases** 页面可下载 `breed.bin` 与 `sysupgrade.bin`；Actions 的 Artifacts 也同时保留。
- 编译失败会自动上传构建日志到 Artifacts，便于定位。

## 查看 / 修改固件版本
- 进 Web「系统 → 概览」，「Firmware Version」一栏显示 `WTC181 ImmortalWrt / LuCI <版本>~<编译日期>-<Breed布局>`，例如 `~20261227-小米r3g` 或 `~20261227-wtc181魔改`；日期越新固件越新，末尾布局表明该固件适配哪个 Breed，两种布局不能交叉刷。
- 无需手工维护版本号：重新编译时会自动写入 `/etc/wtc181-builddate`（构建期生成），缓存标记也会随构建时间戳自动变化，系统内升级保留配置后浏览器会自动刷新显示新版本。

## 首次使用
- 首次刷机 / 恢复出厂后默认管理地址 `192.168.10.1`，进 Web 后先设 root 密码。
- 想用双频合一：网络 → 无线 → 页面底部「双频合一（优先 5G）」点开启；开启后在同一面板输入统一名称、密码（密码留空表示不改，填写则自动启用 WPA2 并统一两个频段）点保存；不想要再点关闭，即恢复原来的两个独立 WiFi 名称和密码。
- 想用快照：系统 → 备份与更新 → 先点「初始化基线」，再创建快照。
- 配置改错想还原：系统 → 备份与更新 → 点「恢复出厂设置 / Perform reset」，确认后自动还原默认配置并重启（回到 `192.168.10.1`）。
- 想抓包审计：网络 → 端口镜像 → 勾选「启用端口镜像」，源端口勾选 `WAN`（抓外网全部流量）或要监控的 LAN 口，监控口建议 `LAN3`，点「保存并应用」；监控口接抓包电脑用 Wireshark 抓包。不用时点「停止并恢复网络」。改动过网络设置或重启网络服务后，需要回该页重新点一次「保存并应用」。
- 流量统计：Web 里的 nlbwmon 页面按内网 IP / 协议看上下行流量（默认存内存盘，重启清零）。
- 连接详情与域名解析：网络 → 连接详情 → 选择设备，即可看该设备当前每条 TCP/UDP 连接的目的地址、域名、端口、累计上下行和状态，支持自动刷新与清除连接；域名来自 dnsmasq 查询日志的最近解析结果，默认编译后自动开启查询日志，若没显示域名先确认该设备刚做过 DNS 解析（CDN 同一 IP 多个域名只显示最近一个，IPv6/日志滚出缓冲区后显示 `-`）。SSH 下仍可用 `conntrack -L / -E / -S`。
- 端口镜像：网络 → 端口镜像（fix36 已修正多选框错位）。
- 恢复出厂：系统 → 备份与更新 → 「恢复出厂设置 / Perform reset」（fix36 已修复无效问题；会还原全部 `etc/config` 并重启回到 `192.168.10.1`）。
- 忘记登录密码：在系统 → 备份与更新 → 点「恢复出厂设置 / Perform reset」，或**开机时按住设备 RESET 键 5 秒以上（运行中长按同样有效）**；恢复完成后全部配置与登录密码回到出厂状态，管理地址 `192.168.10.1`，Web 空密码登录，SSH 需先设置密码。短按 RESET 只重启。
- 动态域名：服务 → 动态 DNS → 「Add new services...」→ 服务提供商选 `3322.org`（或 aliyun.com / dnspod.cn-v3 / cloudflare.com-v4 / duckdns.org / oray.com 等）→ 填查询主机名（如 `xxx.f3322.org`）、用户名、密码，IP 地址来源选 WAN 网络/接口，保存并启用即可。
