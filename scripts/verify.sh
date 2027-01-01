#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODE="${VERIFY_MODE:-sysupgrade}"
OUT="$ROOT/openwrt/bin/targets/ramips/mt7621"

case "$MODE" in
  sysupgrade)
    # fix10: two images are produced.
    #   breed.bin      : raw [uImage kernel 4M][UBI] - uImage magic 27051956
    #   sysupgrade.bin : standard sysupgrade-tar + metadata (tar, gzip or plain)
    ;;
  rescue)
    PAT1='*tplink_wtc181*initramfs-kernel.bin'
    PAT2='*tplink_wtc181*initramfs*.bin'
    MIN_SIZE=1000000
    IMG=$(find "$OUT" -type f \( -name "$PAT1" -o -name "$PAT2" \) -print -quit)
    [ -n "$IMG" ] || { echo "ERROR: no $MODE image found"; exit 1; }
    MAGIC=$(xxd -p -l 4 "$IMG")
    [ "$MAGIC" = "27051956" ] || { echo "ERROR: magic=$MAGIC"; exit 1; }
    SZ=$(stat -c %s "$IMG")
    [ "$SZ" -ge "$MIN_SIZE" ] || { echo "ERROR: image suspiciously small ($SZ bytes)"; exit 1; }
    echo "mode:  $MODE"
    echo "image: $IMG"
    echo "size:  $SZ bytes"
    echo "md5:   $(md5sum "$IMG" | cut -d' ' -f1)"
    echo "uImage header OK (rescue)"
    exit 0
    ;;
  *)
    echo "ERROR: VERIFY_MODE must be sysupgrade or rescue (got: $MODE)"
    exit 1
    ;;
esac

# ---- FIX21: verify compiled rootfs actually contains our custom files ----
# Refuse to accept a stale image that "built OK" but has none of the features.
ROOTFS_LOCAL=$(find "$ROOT/openwrt/build_dir/target-mipsel_24kc_musl" -maxdepth 1 -type d -name 'root-*' -print -quit)
[ -n "$ROOTFS_LOCAL" ] || { echo "ERROR: cannot locate compiled rootfs dir"; exit 1; }
for f in \
  usr/bin/wtc181-smartwifi \
  usr/bin/wtc181-factory-reset \
  usr/share/wtc181-factory/etc/config/system \
  www/cgi-bin/wtc181-smartwifi \
  etc/config/wtc181-smartwifi \
  www/cgi-bin/wtc181-snapshot \
  usr/bin/wtc181-snapshot \
  www/luci-static/resources/view/network/wireless.js \
  www/luci-static/resources/view/system/flash.js \
  etc/init.d/wtc181-version \
  etc/wtc181-builddate \
  etc/wtc181-buildtag \
  etc/config/wtc181-portmirror \
  etc/init.d/wtc181-portmirror \
  etc/init.d/wtc181-conntrack-acct \
  usr/bin/wtc181-portmirror \
  www/cgi-bin/wtc181-portmirror \
  www/luci-static/resources/view/network/portmirror.js \
  usr/share/luci/menu.d/wtc181-portmirror.json \
  usr/share/rpcd/acl.d/wtc181-portmirror.json \
  www/cgi-bin/wtc181-factory-reset \
  www/cgi-bin/wtc181-index \
  www/cgi-bin/wtc181-conns \
  www/luci-static/resources/view/network/connections.js \
  usr/share/luci/menu.d/wtc181-connections.json \
  usr/share/rpcd/acl.d/wtc181-connections.json \
  usr/share/wtc181-factory/etc/config/uhttpd \
  usr/share/wtc181-factory/etc/config/dhcp \
  usr/share/wtc181-factory/etc/config/firewall \
  usr/share/wtc181-factory/etc/config/dropbear \
  usr/share/wtc181-factory/etc/shadow \
  etc/rc.button/reset \
  etc/init.d/ddns \
  etc/config/ddns \
  usr/bin/ddns \
  usr/share/ddns/default/3322.org.json \
  usr/share/luci/menu.d/luci-app-ddns.json \
  www/luci-static/resources/view/ddns/overview.js \
  usr/bin/curl \
  etc/sysctl.conf \
  etc/init.d/zram; do
  [ -f "$ROOTFS_LOCAL/$f" ] || { echo "ERROR: $f missing from compiled rootfs"; exit 1; }
done
grep -q 'tplink,wtc181' "$ROOTFS_LOCAL/lib/upgrade/platform.sh" \
  || { echo "ERROR: platform.sh in compiled rootfs lacks wtc181 upgrade branch"; exit 1; }
grep -q '__wtcSmartRender' "$ROOTFS_LOCAL/www/luci-static/resources/view/network/wireless.js" \
  || { echo "ERROR: wireless.js in compiled rootfs lacks smartwifi button"; exit 1; }
grep -q 'action=setuni' "$ROOTFS_LOCAL/www/luci-static/resources/view/network/wireless.js" \
  || { echo "ERROR: wireless.js in compiled rootfs lacks unified wifi settings"; exit 1; }
grep -q 'setuni)' "$ROOTFS_LOCAL/usr/bin/wtc181-smartwifi" \
  || { echo "ERROR: smartwifi CLI in compiled rootfs lacks setuni support"; exit 1; }
grep -q 'psk2' "$ROOTFS_LOCAL/usr/bin/wtc181-smartwifi" \
  || { echo "ERROR: smartwifi CLI cannot enable unified WPA2 password"; exit 1; }
grep -q 'wtc181-factory-reset' "$ROOTFS_LOCAL/www/luci-static/resources/view/system/flash.js" \
  || { echo "ERROR: compiled flash.js has no factory-reset button"; exit 1; }
grep -q "wtc181-factory-reset',{method:'POST'" "$ROOTFS_LOCAL/www/luci-static/resources/view/system/flash.js" \
  || { echo "ERROR: flash.js factory reset does not call the CGI wrapper"; exit 1; }
grep -q 'admin/network/connections' "$ROOTFS_LOCAL/usr/share/luci/menu.d/wtc181-connections.json" \
  || { echo "ERROR: connection details LuCI menu entry missing"; exit 1; }
grep -q 'action=list' "$ROOTFS_LOCAL/www/luci-static/resources/view/network/connections.js" \
  || { echo "ERROR: connection details LuCI view missing API call"; exit 1; }
grep -q 'dnsmasq' "$ROOTFS_LOCAL/www/cgi-bin/wtc181-conns" \
  || { echo "ERROR: connection details CGI lacks dnsmasq domain mapping"; exit 1; }
grep -q 'toggleSort' "$ROOTFS_LOCAL/www/luci-static/resources/view/network/connections.js" \
  || { echo "ERROR: connection details view lacks FIX38 sorting"; exit 1; }
grep -q 'applyFilters' "$ROOTFS_LOCAL/www/luci-static/resources/view/network/connections.js" \
  || { echo "ERROR: connection details view lacks FIX38 filtering"; exit 1; }
grep -q 'grid-template-columns' "$ROOTFS_LOCAL/www/luci-static/resources/view/network/portmirror.js" \
  || { echo "ERROR: port mirror view lacks FIX38 aligned checkbox grid"; exit 1; }
grep -q 'Status: 302 Found' "$ROOTFS_LOCAL/www/cgi-bin/wtc181-index" \
  && grep -q 'Location: /cgi-bin/luci/' "$ROOTFS_LOCAL/www/cgi-bin/wtc181-index" \
  || { echo "ERROR: index CGI wrong content (expected 302 redirect to /cgi-bin/luci/)"; exit 1; }
grep -q 'Cache-Control: no-store' "$ROOTFS_LOCAL/www/cgi-bin/wtc181-index" \
  || { echo "ERROR: index CGI lacks no-store Cache-Control"; exit 1; }
grep -q 'logqueries' "$ROOTFS_LOCAL/etc/init.d/wtc181-version" \
  || { echo "ERROR: wtc181-version init does not enable dnsmasq logqueries"; exit 1; }
grep -q 'wtc181-index' "$ROOTFS_LOCAL/etc/uci-defaults/98-wtc181-defaults" \
  || { echo "ERROR: 98-wtc181-defaults does not configure uhttpd index_page"; exit 1; }
grep -q 'passwd -d root' "$ROOTFS_LOCAL/usr/bin/wtc181-factory-reset" \
  || { echo "ERROR: factory reset does not clear root password"; exit 1; }
grep -q 'etc/shadow' "$ROOTFS_LOCAL/usr/bin/wtc181-factory-reset" \
  || { echo "ERROR: factory reset does not restore /etc/shadow"; exit 1; }
grep -q 'wtc181-factory-reset' "$ROOTFS_LOCAL/etc/rc.button/reset" \
  || { echo "ERROR: RESET button override missing factory reset call"; exit 1; }
grep -q 'return 5' "$ROOTFS_LOCAL/etc/rc.button/reset" \
  || { echo "ERROR: RESET button override missing 5s hold timeout"; exit 1; }
grep -q 'root::' "$ROOTFS_LOCAL/usr/share/wtc181-factory/etc/shadow" \
  || { echo "ERROR: factory shadow snapshot does not have empty root password"; exit 1; }
grep -q 'admin/services/ddns' "$ROOTFS_LOCAL/usr/share/luci/menu.d/luci-app-ddns.json" \
  || { echo "ERROR: DDNS LuCI menu entry missing"; exit 1; }
grep -q '3322.org' "$ROOTFS_LOCAL/usr/share/ddns/default/3322.org.json" \
  || { echo "ERROR: DDNS 3322.org provider definition missing"; exit 1; }
grep -q 'vm.min_free_kbytes=8192' "$ROOTFS_LOCAL/etc/sysctl.conf" \
  || { echo "ERROR: sysctl.conf in compiled rootfs lacks vm.min_free_kbytes=8192"; exit 1; }
grep -q 'vm.swappiness=30' "$ROOTFS_LOCAL/etc/sysctl.conf" \
  || { echo "ERROR: sysctl.conf in compiled rootfs lacks vm.swappiness=30"; exit 1; }
grep -q "zram_size_mb='32'" "$ROOTFS_LOCAL/etc/uci-defaults/98-wtc181-defaults" \
  || { echo "ERROR: compiled 98-wtc181-defaults lacks zram defaults"; exit 1; }
if find "$ROOTFS_LOCAL" -iname '*passwall*' -print -quit | grep -q .; then
  echo "ERROR: PassWall files are still present in compiled rootfs"; exit 1
fi
find "$ROOTFS_LOCAL/lib/modules" -name 'zram.ko' -print -quit | grep -q . \
  || { echo "ERROR: compiled rootfs lacks zram.ko kernel module"; exit 1; }
for f in \
  usr/bin/wtc181-portmirror \
  www/cgi-bin/wtc181-portmirror \
  etc/init.d/wtc181-portmirror \
  etc/init.d/wtc181-conntrack-acct \
  www/cgi-bin/wtc181-factory-reset \
  www/cgi-bin/wtc181-index \
  www/cgi-bin/wtc181-conns \
  etc/rc.button/reset \
  etc/init.d/ddns \
  usr/bin/ddns \
  usr/bin/curl; do
  [ -x "$ROOTFS_LOCAL/$f" ] || { echo "ERROR: compiled rootfs lacks executable $f"; exit 1; }
done
grep -q "option enabled '0'" "$ROOTFS_LOCAL/etc/config/wtc181-portmirror" \
  || { echo "ERROR: port mirror default config must start disabled"; exit 1; }
grep -q 'matchall' "$ROOTFS_LOCAL/usr/bin/wtc181-portmirror" \
  && grep -q 'mirred egress mirror' "$ROOTFS_LOCAL/usr/bin/wtc181-portmirror" \
  || { echo "ERROR: portmirror CLI lacks tc matchall/mirred rules"; exit 1; }
grep -q 'admin/network/portmirror' "$ROOTFS_LOCAL/usr/share/luci/menu.d/wtc181-portmirror.json" \
  || { echo "ERROR: port mirror LuCI menu entry missing"; exit 1; }
grep -q 'wtc181-portmirror' "$ROOTFS_LOCAL/etc/uci-defaults/98-wtc181-defaults" \
  || { echo "ERROR: 98-wtc181-defaults does not enable wtc181-portmirror"; exit 1; }
for m in sch_ingress.ko cls_matchall.ko act_mirred.ko nf_conntrack_netlink.ko; do
  find "$ROOTFS_LOCAL/lib/modules" -name "$m" -print -quit | grep -q . \
    || { echo "ERROR: compiled rootfs lacks $m kernel module"; exit 1; }
done
# FIX35: tc-full installs the binary as /usr/libexec/tc-full (a file), not
# /usr/libexec/tc-full/tc.
for b in usr/libexec/tc-full usr/sbin/nlbwmon usr/sbin/conntrack; do
  [ -x "$ROOTFS_LOCAL/$b" ] || { echo "ERROR: compiled rootfs lacks $b"; exit 1; }
done
[ -f "$ROOTFS_LOCAL/etc/init.d/nlbwmon" ] \
  || { echo "ERROR: compiled rootfs lacks /etc/init.d/nlbwmon"; exit 1; }
CACHE_TAG_B=$(cat "$ROOTFS_LOCAL/etc/wtc181-buildtag" 2>/dev/null | tr -d ' \r\n')
echo "$CACHE_TAG_B" | grep -qE '^wtc181-[0-9]{14}-r39-(r3g|wtc181mod)$' \
  || { echo "ERROR: /etc/wtc181-buildtag invalid (got '$CACHE_TAG_B')"; exit 1; }
grep -q "$CACHE_TAG_B" "$ROOTFS_LOCAL/www/luci-static/resources/luci.js" \
  || { echo "ERROR: compiled luci.js cache tag does not match build tag $CACHE_TAG_B"; exit 1; }
grep -rqa "luci.js?v=${CACHE_TAG_B}" "$ROOTFS_LOCAL/usr/share/ucode" \
  || { echo "ERROR: compiled theme header does not cache-bust luci.js with build tag $CACHE_TAG_B"; exit 1; }
grep -q "compat_version='1.1'" "$ROOTFS_LOCAL/etc/uci-defaults/98-wtc181-defaults" \
  || { echo "ERROR: running-system compat_version not 1.1 - upgrade may be blocked"; exit 1; }
BUILDDATE_B=$(cat "$ROOTFS_LOCAL/etc/wtc181-builddate" 2>/dev/null | tr -d ' \r\n')
echo "$BUILDDATE_B" | grep -qE '^[0-9]{8}$' \
  || { echo "ERROR: /etc/wtc181-builddate invalid (got '$BUILDDATE_B'), expected YYYYMMDD"; exit 1; }
echo "Firmware build date (shown as version): $BUILDDATE_B"
SYSJS_BUILT=$(find "$ROOTFS_LOCAL/www/luci-static/resources/view/status/include" -name '10_system.js' -print -quit)
[ -n "$SYSJS_BUILT" ] || { echo "ERROR: overview JS 10_system.js missing from rootfs"; exit 1; }
grep -q "WTC181 ImmortalWrt / " "$SYSJS_BUILT" \
  || { echo "ERROR: overview JS does not show concise WTC181 ImmortalWrt version"; exit 1; }
grep -q "~${BUILDDATE_B}" "$SYSJS_BUILT" \
  || { echo "ERROR: overview JS build date does not match /etc/wtc181-builddate ($BUILDDATE_B)"; exit 1; }
if grep -q "WTC181 v" "$SYSJS_BUILT"; then
  echo "ERROR: overview JS still carries a vX.Y version prefix (fix26 removes it)"; exit 1
fi
echo "OK: overview will display WTC181 ImmortalWrt / LuCI ...~${BUILDDATE_B}"
echo "Custom files verified in compiled rootfs"

# ---- sysupgrade mode: verify BOTH images ----
BREED=$(find "$OUT" -type f -name '*tplink_wtc181*breed.bin' -print -quit)
[ -n "$BREED" ] || { echo "ERROR: breed image not found"; exit 1; }
BMAGIC=$(xxd -p -l 4 "$BREED")
[ "$BMAGIC" = "27051956" ] || { echo "ERROR: breed not a uImage (magic=$BMAGIC)"; exit 1; }
BSZ=$(stat -c %s "$BREED")
[ "$BSZ" -ge 4000000 ] || { echo "ERROR: breed image suspiciously small ($BSZ)"; exit 1; }

SYSU=$(find "$OUT" -type f -name '*tplink_wtc181*sysupgrade.bin' -print -quit)
[ -n "$SYSU" ] || { echo "ERROR: sysupgrade (tar) image not found"; exit 1; }
if tar tzf "$SYSU" 2>/dev/null | grep -q 'CONTROL'; then
  TAROK=1
elif tar tf "$SYSU" 2>/dev/null | grep -q 'CONTROL'; then
  TAROK=1
else
  TAROK=0
fi
[ "$TAROK" = 1 ] || { echo "ERROR: sysupgrade tar has no CONTROL entry"; exit 1; }
SSZ=$(stat -c %s "$SYSU")
[ "$SSZ" -ge 1000000 ] || { echo "ERROR: sysupgrade image suspiciously small ($SSZ)"; exit 1; }

echo "mode:       $MODE"
echo "breed:      $BREED ($BSZ bytes, md5 $(md5sum "$BREED" | cut -d' ' -f1))"
echo "sysupgrade: $SYSU ($SSZ bytes, md5 $(md5sum "$SYSU" | cut -d' ' -f1))"
echo "uImage header OK (breed) + sysupgrade-tar CONTROL entry OK"
