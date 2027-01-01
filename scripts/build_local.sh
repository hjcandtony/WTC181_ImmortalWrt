#!/usr/bin/env bash
# Local reproduction of the GitHub Actions build.
# Run from any directory on Ubuntu 22.04/24.04 or WSL2.
#
# Usage:
#   ./scripts/build_local.sh [branch] [wifi_mac_2g] [wifi_mac_5g] [lan_mac]
#   MODE=rescue ./scripts/build_local.sh [branch] [wifi_mac_2g] [wifi_mac_5g]
#
# MODE defaults to sysupgrade (the production firmware). Set MODE=rescue
# only when you intentionally want the minimal initramfs recovery image.
set -euo pipefail

MODE="${MODE:-sysupgrade}"
BRANCH="${1:-v25.12.2}"
MAC2G="${2:-00:0C:43:26:46:78}"
MAC5G="${3:-00:0C:43:26:59:97}"
MACLAN="${4:-00:0C:43:26:46:79}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

case "$MODE" in
  sysupgrade) CFG=diffconfig.sysupgrade ;;
  rescue)     CFG=diffconfig.initramfs ;;
  *) echo "ERROR: MODE must be sysupgrade or rescue"; exit 1 ;;
esac

cd "$ROOT"
rm -rf openwrt
git clone --depth 1 -b "$BRANCH" https://github.com/immortalwrt/immortalwrt.git openwrt
cd openwrt
./scripts/feeds update -a
./scripts/feeds install -a

# FIX20: force LuCI to invalidate the browser JS cache on each build.
# luci.js derives ?v= from the luci source revision; if the revision is
# unchanged, browsers reuse the cached wireless.js and the new
# "双频合一" button never shows up. Patch luci-base source BEFORE make so the
# cache-bust tag is compiled into the image.
# FIX26: no manual vX.Y version number - the build date identifies the build,
# and the cache-bust tag comes from the build timestamp so every rebuild gets
# a fresh tag.
BUILDTS=$(TZ=Asia/Shanghai date +%Y%m%d%H%M%S)
BUILDDATE=${BUILDTS:0:8}
CACHE_TAG="wtc181-${BUILDTS}-r39"
LUCI_JS=feeds/luci/modules/luci-base/htdocs/luci-static/resources/luci.js
[ -f "$LUCI_JS" ] || { echo "ERROR: luci.js source not found for cache-bust"; exit 1; }
sed -i -E "s/setenv[.]resource_version[[:space:]]*=[[:space:]]*m\[2\];/setenv.resource_version = m[2] ? m[2] + '-$CACHE_TAG' : '$CACHE_TAG';/" "$LUCI_JS"
grep -q "$CACHE_TAG" "$LUCI_JS" || { echo "ERROR: luci.js cache-bust patch failed"; exit 1; }
# FIX38: put this build tag into the theme header luci.js/cbi.js script URLs so
# browsers never keep an old cached luci.js (and thus old view JS) after upgrade.
CACHE_TAG="$CACHE_TAG" python3 - <<'PYEOF'
import os, glob, re
tag = os.environ['CACHE_TAG']
hits = 0
for p in sorted(glob.glob('feeds/luci/**/header.ut', recursive=True)):
    s = open(p, encoding='utf-8').read()
    if 'luci.js?v=' not in s:
        continue
    s2 = re.sub(r'luci\.js\?v=\{\{\s*version\.luciversion\s*\}\}', 'luci.js?v=' + tag, s)
    s2 = re.sub(r'cbi\.js\?v=\{\{\s*version\.luciversion\s*\}\}', 'cbi.js?v=' + tag, s2)
    if s2 == s:
        s2 = re.sub(r'luci\.js\?v=[^"\']+', 'luci.js?v=' + tag, s)
        s2 = re.sub(r'cbi\.js\?v=[^"\']+', 'cbi.js?v=' + tag, s2)
    if s2 == s:
        raise SystemExit('ERROR: cannot rewrite luci.js tag in ' + p)
    open(p, 'w', encoding='utf-8', newline='\n').write(s2)
    print('Cache-bust header patched:', p)
    hits += 1
if not hits:
    raise SystemExit('ERROR: theme header.ut with luci.js not found in feeds')
PYEOF
grep -rq "luci.js?v=${CACHE_TAG}" feeds/luci || { echo "ERROR: theme header cache-bust patch failed"; exit 1; }
echo "Cache-bust tag: $CACHE_TAG"

# FIX22: inject our firmware version into the LuCI overview page.
# procd caches boardinfo.release at boot, so editing /etc/openwrt_release is
# not enough; baking the version into the view JS is deterministic and a new
# image carries a new JS showing the new version after in-system upgrades.
# FIX26: display "WTC181 ImmortalWrt / LuCI Master <ver>~<build date>" (no vX.Y).
SYSJS=$(find feeds/luci -path '*/luci-static/resources/view/status/include/10_system.js' -print -quit)
[ -n "$SYSJS" ] || { echo "ERROR: cannot find luci 10_system.js to inject version"; exit 1; }
BUILDDATE="$BUILDDATE" SYSJS="$SYSJS" python3 - <<'PYEOF'
import os
p=os.environ['SYSJS']; dt=os.environ['BUILDDATE']
s=open(p,encoding='utf-8').read()
old="_('Firmware Version'), (L.isObject(boardinfo.release) ? boardinfo.release.description + ' / ' : '') + (luciversion || ''),"
new=("_('Firmware Version'), 'WTC181 ImmortalWrt / ' + "
     "String(luciversion || '').replace(/~[0-9a-f]+$/, '') + '~%s',") % dt
assert s.count(old)==1, 'Firmware Version expression not found (unexpected luci layout)'
open(p,'w',encoding='utf-8',newline='\n').write(s.replace(old,new))
PYEOF
grep -q "WTC181 ImmortalWrt / " "$SYSJS" || { echo "ERROR: version injection into overview JS failed"; exit 1; }
grep -q "~${BUILDDATE}" "$SYSJS" || { echo "ERROR: build date injection into overview JS failed"; exit 1; }
echo "Overview will show: WTC181 ImmortalWrt / LuCI ...~${BUILDDATE}"

cp "$ROOT/patches/mt7621_tplink_wtc181.dts" \
   target/linux/ramips/dts/mt7621_tplink_wtc181.dts
# master mt7621 FEATURES has no "ubifs" -> USES_UBIFS unset -> defconfig
# drops CONFIG_TARGET_ROOTFS_UBIFS. Add it so the UBIFS sysupgrade builds.
if ! grep -q 'ubifs' target/linux/ramips/mt7621/target.mk; then
  sed -i 's/^FEATURES+=nand /FEATURES+=nand ubifs /' \
         target/linux/ramips/mt7621/target.mk
fi
if ! grep -q 'define Device/tplink_wtc181' target/linux/ramips/image/mt7621.mk; then
  cat "$ROOT/patches/wtc181-device.mk" >> target/linux/ramips/image/mt7621.mk
fi
# FIX18: image metadata compat_version = 1.1 (via $(Device/nand) inheriting
# dsa-migration), matching the running system UCI set by 98-wtc181-defaults.
# All upgrade paths compare 1.1 == 1.1 and pass without force.
# wtc181 must go through nand_do_upgrade so the sysupgrade-tar image works
# from inside the running system. CI_* defaults (kernel/ubi/rootfs) match DTS.
mkdir -p package/base-files/files/lib/upgrade
cp "$ROOT/patches/platform.sh" \
   package/base-files/files/lib/upgrade/platform.sh
grep -q 'tplink,wtc181' package/base-files/files/lib/upgrade/platform.sh \
  || { echo "ERROR: platform.sh patch missing wtc181"; exit 1; }
cp -r "$ROOT/files/." files/
# FIX36: snapshot the COMPLETE factory /etc/config (package defaults + files/
# overlay) into /usr/share/wtc181-factory/etc/config by hooking prepare_rootfs.
python3 - <<'PYEOF'
p='include/rootfs.mk'
s=open(p,encoding='utf-8').read()
anchor="\t@mkdir -p $(1)/etc/rc.d\n"
assert s.count(anchor)==1, 'prepare_rootfs anchor not found'
hook=("\t@if [ -d '$(1)/usr/share/wtc181-factory' ]; then \\\n"
      "\t\trm -rf '$(1)/usr/share/wtc181-factory/etc/config'; \\\n"
      "\t\tmkdir -p '$(1)/usr/share/wtc181-factory/etc/config'; \\\n"
      "\t\tcp -a '$(1)/etc/config/.' '$(1)/usr/share/wtc181-factory/etc/config/'; \\\n"
      "\t\tcp -a '$(1)/etc/shadow' '$(1)/usr/share/wtc181-factory/etc/shadow'; \\\n"
      "\t\tchmod 600 '$(1)/usr/share/wtc181-factory/etc/shadow'; \\\n"
      "\t\tls '$(1)/usr/share/wtc181-factory/etc/config' | wc -l; \\\n"
      "\tfi\n")
assert 'wtc181-factory' not in s
open(p,'w',encoding='utf-8',newline='\n').write(s.replace(anchor, anchor+hook))
PYEOF
grep -q 'wtc181-factory' include/rootfs.mk || { echo "ERROR: rootfs.mk factory snapshot hook patch failed"; exit 1; }
# FIX26: stamp this build's date / cache-bust tag into the image (written
# AFTER the copy so the repo's placeholder files cannot win).
printf '%s\n' "$BUILDDATE" > files/etc/wtc181-builddate
printf '%s\n' "$CACHE_TAG" > files/etc/wtc181-buildtag
chmod +x files/etc/hotplug.d/firmware/11-mt76-caldata
chmod +x files/etc/uci-defaults/99-vpn-default-off 2>/dev/null || true
chmod +x files/etc/uci-defaults/98-wtc181-defaults 2>/dev/null || true
chmod +x files/etc/rc.button/reset 2>/dev/null || true
chmod +x files/etc/init.d/wtc181-netled 2>/dev/null || true
chmod +x files/etc/init.d/wtc181-version 2>/dev/null || true
chmod +x files/usr/bin/wtc181-netled 2>/dev/null || true
# Snapshot feature: CGI + CLI must be executable or LuCI buttons fail.
chmod +x files/www/cgi-bin/wtc181-snapshot 2>/dev/null || true
chmod +x files/usr/bin/wtc181-snapshot 2>/dev/null || true
# Dual-band "prefer 5G" toggle: CGI + CLI must be executable.
chmod +x files/www/cgi-bin/wtc181-smartwifi 2>/dev/null || true
chmod +x files/usr/bin/wtc181-smartwifi 2>/dev/null || true
chmod +x files/usr/bin/wtc181-factory-reset 2>/dev/null || true
chmod +x files/www/cgi-bin/wtc181-factory-reset 2>/dev/null || true
chmod +x files/www/cgi-bin/wtc181-index 2>/dev/null || true
chmod +x files/www/cgi-bin/wtc181-conns 2>/dev/null || true
# FIX34: port mirror CLI + CGI + init scripts must be executable.
chmod +x files/usr/bin/wtc181-portmirror 2>/dev/null || true
chmod +x files/www/cgi-bin/wtc181-portmirror 2>/dev/null || true
chmod +x files/etc/init.d/wtc181-portmirror 2>/dev/null || true
chmod +x files/etc/init.d/wtc181-conntrack-acct 2>/dev/null || true
sed -i "s/__WIFI_MAC_2G__/$MAC2G/" files/etc/config/wireless
sed -i "s/__WIFI_MAC_5G__/$MAC5G/" files/etc/config/wireless
# WiFi 6 guard (BUILD-TIME ONLY): refuse to build if defaults are not HE.
# Runtime config is never touched, so user-chosen modes are preserved.
grep -q "option htmode 'HE20'" files/etc/config/wireless || { echo "ERROR: 2.4G default must be HE20 (WiFi 6)"; exit 1; }
grep -q "option htmode 'HE80'" files/etc/config/wireless || { echo "ERROR: 5G default must be HE80 (WiFi 6)"; exit 1; }
# China localisation guard (fix15): country CN, OPEN WiFi (no password),
# POSIX TZ, China-reachable NTP. opkg mirror script removed (master uses apk).
[ "$(grep -c "option country 'CN'" files/etc/config/wireless)" -eq 2 ] \
  || { echo "ERROR: both radios must set country CN"; exit 1; }
[ "$(grep -c "option encryption 'none'" files/etc/config/wireless)" -eq 2 ] \
  || { echo "ERROR: both WiFi APs must be open (encryption none)"; exit 1; }
if grep -q "option key '" files/etc/config/wireless; then
  echo "ERROR: WiFi must ship with NO preset password (key line present)"
  exit 1
fi
grep -q "option timezone 'CST-8'" files/etc/config/system \
  || { echo "ERROR: system timezone must be POSIX CST-8 (UTC+8)"; exit 1; }
grep -q "ntp.aliyun.com" files/etc/config/system \
  || { echo "ERROR: NTP must use ntp.aliyun.com"; exit 1; }
grep -q "time.cloud.tencent.com" files/etc/config/system \
  || { echo "ERROR: NTP must use Tencent time.cloud.tencent.com"; exit 1; }
if grep -q "cn.ntp.org.cn" files/etc/config/system; then
  echo "ERROR: broken NTP source cn.ntp.org.cn must be removed"
  exit 1
fi
# MT76 reads MAC from inline EEPROM, ignoring wifi-device macaddr; patch it too
MAC2G_HEX=$(echo "$MAC2G" | tr ':' ' ' | tr 'A-Z' 'a-z')
MAC5G_HEX=$(echo "$MAC5G" | tr ':' ' ' | tr 'A-Z' 'a-z')
DTS=target/linux/ramips/dts/mt7621_tplink_wtc181.dts
sed -i "s/00 0c 43 26 46 78 00 0c 43 26 59 97/$MAC2G_HEX $MAC5G_HEX/" "$DTS"
grep -q "$MAC2G_HEX" "$DTS" || { echo "ERROR: eeprom MAC patch failed"; exit 1; }
# FIX27: LAN (gmac0) MAC address from workflow / 4th argument.
echo "$MACLAN" | grep -qE '^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$' \
  || { echo "ERROR: invalid lan_mac '$MACLAN' (want XX:XX:XX:XX:XX:XX)"; exit 1; }
LAN_HEX=$(echo "$MACLAN" | tr -d ':' | sed 's/../& /g;s/ $//' | tr 'A-Z' 'a-z')
sed -i "s/mac-address = \[00 0c 43 26 46 79\]/mac-address = [$LAN_HEX]/" "$DTS"
grep -q "mac-address = \[${LAN_HEX}\]" "$DTS" \
  || { echo "ERROR: LAN MAC patch failed (gmac0 mac-address not updated)"; exit 1; }
# FIX27/FIX36: marker dir; rootfs.mk hook above fills the complete factory
# /etc/config snapshot after package configs + files/ overlay are in place.
mkdir -p files/usr/share/wtc181-factory
cp "$ROOT/config/$CFG" .config

make defconfig
if ! grep -q '^CONFIG_TARGET_ramips_mt7621_DEVICE_tplink_wtc181=y$' .config; then
  echo "ERROR: WTC181 device was not selected after make defconfig"
  echo "Check config/$CFG"
  exit 1
fi
if [ "$MODE" = sysupgrade ]; then
  for sym in CONFIG_PACKAGE_luci=y CONFIG_PACKAGE_luci-proto-ppp=y \
             CONFIG_PACKAGE_luci-theme-argon=y; do
    grep -q "^$sym$" .config || { echo "ERROR: missing $sym after make defconfig"; exit 1; }
  done
fi
make -j"$(nproc)"
VERIFY_MODE="$MODE" bash "$ROOT/scripts/verify.sh"
