# WTC181 定制固件（ImmortalWrt）— fix33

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
> fix30 新增（zram + PassWall）：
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
- **VPN**：WireGuard / OpenVPN / IPsec 已内置，默认关闭，用时在 Web 开启
- **PassWall**：已内置（含所需 tproxy/socket 内核模块与 `ip-full`），默认关闭；与 HomeProxy 二选一，勿同时开启（115MB 内存 OOM 风险）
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
