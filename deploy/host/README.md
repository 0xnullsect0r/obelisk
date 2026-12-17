# Proxmox host (Ari's R420)

VM 120 `obelisk`, Debian 13 generic cloud image, created like this (disks by-id, serials passed through
so the VM picks them by serial; see `deploy/vm/disks.env`):

```sh
qm create 120 --name obelisk --ostype l26 --machine q35 --bios ovmf --efidisk0 local-lvm:1,efitype=4m,pre-enrolled-keys=0 \
  --cpu host --cores 12 --memory 24576 --balloon 0 --scsihw virtio-scsi-single --net0 virtio,bridge=vmbr0 \
  --agent enabled=1 --serial0 socket --vga serial0 --onboot 1 --tags obelisk
qm set 120 --scsi0 local-lvm:0,import-from=/mnt/pve/sda/import/debian-13-generic-amd64.qcow2,iothread=1,discard=on,ssd=1
qm resize 120 scsi0 64G
qm set 120 --scsi1 local-lvm:200,iothread=1,discard=on,ssd=1,backup=1          # /opt/obelisk/appdata
qm set 120 --scsi2 /dev/disk/by-id/ata-WDC_WD20NPVX-00EA4T0_WD-WX91AA3N4883,backup=0,serial=WD-WX91AA3N4883   # disk1
qm set 120 --scsi3 /dev/disk/by-id/ata-WDC_WD20NPVX-00EA4T0_WD-WXF1AA3X6456,backup=0,serial=WD-WXF1AA3X6456   # disk2
qm set 120 --scsi4 /dev/disk/by-id/ata-WDC_WD20NPVX-00EA4T0_WD-WX91AA3W1926,backup=0,serial=WD-WX91AA3W1926   # parity1
qm set 120 --scsi5 /dev/disk/by-id/ata-OCZ-AGILITY3_OCZ-3F122Y756BNWO7X2,backup=0,ssd=1,discard=on,serial=OCZ-3F122Y756BNWO7X2  # /scratch
qm set 120 --scsi6 /dev/disk/by-id/ata-OCZ-AGILITY3_OCZ-4DJ4M042C5KK87S2,backup=0,ssd=1,discard=on,serial=OCZ-4DJ4M042C5KK87S2  # /fast
qm set 120 --usb0 host=05ac:1500                                               # Apple SuperDrive
qm set 120 --ide2 local-lvm:cloudinit --boot order=scsi0 --ciuser aric --sshkeys <keys> --ipconfig0 ip=dhcp
# after first boot: qm set 120 --delete ide2 (then shutdown + start) so the SuperDrive is /dev/sr0 everywhere
```

Backups on the host: Proxmox job `obelisk-weekly` (Sun 02:30, VM 120 to `sda`, keep 4; media disks are
`backup=0`). restic repository `/mnt/pve/sda/obelisk-restic`, owned by the unprivileged host user
`obelisk-backup` (home `/var/lib/obelisk-backup`); the VM reaches it over sftp with a key restricted to
`sftp-server` in that user's `authorized_keys`, so a compromised VM can't write anywhere else on the host
(it used to be root's key until 2026-12-16).

Rollback: `qm stop 120 && qm destroy 120`, remove the job (`pvesh delete /cluster/backup/obelisk-weekly`), `userdel -r obelisk-backup`
and the restic key line.

Off-box copy: `/usr/local/sbin/obelisk-offbox` + `obelisk-offbox.timer` (daily 06:00) on the host rsyncs the
encrypted restic repository to the aetheris VM (`~/backups/obelisk-restic`; key restricted to `rrsync` in
that folder). It refuses to copy past 100 GB (logged as `obelisk-offbox`), because the music set will
outgrow that VM; move it to a bigger target before then. Rollback: disable the timer, remove the
`obelisk-offbox@proxmox` line on aetheris.

Disk health: `obelisk-smart` (+ `obelisk-smart.timer`, hourly; files here) writes the passed-through disks' SMART
summary to `/var/lib/obelisk-backup/smart.json`; the VM's host agent fetches it with the backup key and
Settings → Libraries & storage shows it. Inside the VM, QEMU only reports a fake "PASSED".
