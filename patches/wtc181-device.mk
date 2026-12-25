# Appended to target/linux/ramips/image/mt7621.mk by the workflow
# when upstream does not already define tplink_wtc181.
#
# breed-mt7621-r3g writes and boots a raw firmware at 0x200000 (NOT the
# vendor WTC181 0x6c0000). We build a classic uImage(kernel) + UBI raw
# firmware that Breed can flash and bootm directly:
#
#   [ uImage kernel, padded to 4 MiB ][ UBI image with one rootfs volume ]
#
# This lands in the two static DTS partitions:
#   kernel @ 0x200000 (4 MiB)   <- uImage
#   ubi    @ 0x600000 (rest)    <- UBI image, rootfs = UBIFS(autoresize)
#
# WHY UBI (fix9, replaces fix7/8 squashfs+jffs2):
#   jffs2 cannot tolerate a bad erase block. This unit has a real bad
#   block at 0x7dc0000; jffs2 scanning it aborted the whole overlay and
#   fell back to a tmpfs overlay (config lost each reboot). fix8 worked
#   around it by truncating the partition, but bad-block positions differ
#   per device. UBI scans all PEBs, skips bad ones and remaps them onto
#   reserved good PEBs (UBINIZE_OPTS = -E 5), so it self-heals no matter
#   where a bad block appears. This is the same mechanism the vendor
#   firmware used, and the only general fix for a product line.
#
# UBI rootfs is a SINGLE autoresize "rootfs" volume (see ubinize-image.sh:
# UBIFS rootfs => autoresize=1, no separate rootfs_data volume). The
# writable overlay lives inside UBIFS itself, so config persists.

# Two images are produced (fix10):
#   *-breed.bin        : raw [uImage kernel 4M][UBI] for Breed Web "firmware
#                        update" (writes at 0x200000, boots from there).
#                        Overwrites config; used for rescue / first flash.
#   *-sysupgrade.bin   : standard OpenWrt sysupgrade-tar + metadata, flashed
#                        from INSIDE the running system (LuCI or sysupgrade).
#                        Its UBIFS root is written into the existing rootfs
#                        volume and /etc/config is preserved.
# Both share the same DTS/KERNEL/UBI parameters so they are interchangeable.

define Device/tplink_wtc181
  $(Device/nand)
  # FIX18: $(Device/nand) inherits dsa-migration, which stamps
  # compat_version=1.1 into the sysupgrade metadata. This is intentional:
  # 98-wtc181-defaults pins the running system UCI to the SAME 1.1 value,
  # so every upgrade path compares 1.1 == 1.1 and passes. Do NOT remove
  # dsa-migration here, and do NOT lower the defaults value to 1.0 —
  # either one alone breaks the in-system keep-config upgrade.
  DEVICE_VENDOR := TP-Link
  DEVICE_MODEL := WTC181
  DEVICE_DTS := mt7621_tplink_wtc181
  DEVICE_PACKAGES := kmod-mt7915e kmod-mt76-connac-lib kmod-mt7915-firmware wpad-basic-mbedtls -uboot-envtools
  KERNEL_LOADADDR := 0x80001000
  KERNEL := kernel-bin | append-dtb | lzma | uImage lzma
  IMAGE_SIZE := 124928k
  PAGESIZE := 2048
  BLOCKSIZE := 128k
  MKUBIFS_OPTS := -m 2048 -e 124KiB -c 1024
  IMAGES := breed.bin sysupgrade.bin
  IMAGE/breed.bin := append-kernel | pad-to $$(KERNEL_SIZE) | append-ubi | check-size
  IMAGE/sysupgrade.bin := sysupgrade-tar | append-metadata
endef
TARGET_DEVICES += tplink_wtc181
