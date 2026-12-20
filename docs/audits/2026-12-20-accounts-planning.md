# Audit akun, revisi dan jadwal — 20 Desember 2026

Pemeriksaan melanjutkan rilis `038ee72`. Empat temuan direproduksi menggunakan action/modul aplikasi dan data sintetis.

| Alur | Temuan | Perbaikan |
| --- | --- | --- |
| Pembuatan sesi login | Verifikasi akun dan pembuatan sesi memakai operasi terpisah. Perubahan password/penguncian/nonaktif di antaranya belum diperiksa saat sesi baru disimpan. | Pembuatan sesi mengunci akun, memeriksa kembali status aktif, credential yang telah diverifikasi dan masa penguncian, lalu menyimpan sesi pada transaksi yang sama. Cookie baru ditetapkan setelah commit. Pergantian password/nonaktif tetap dapat mencabut sesi yang sudah lebih dahulu dibuat. |
| Tanggal selesai proyek | Form master dapat membuat atau mengubah proyek menjadi Closed dengan tanggal aktual masa depan. Ini juga dapat memenuhi syarat status untuk invoice sebelum tanggal tersebut. | Kedua action master memeriksa tanggal aktual terhadap hari bisnis sesuai APP_TIME_ZONE, menampilkan kesalahan pada field dan menolak sebelum penyimpanan. Tanggal hari ini dan sebelumnya tetap berlaku. |
| Tautan Time Plan ke batch | Pekerjaan 0% yang sudah mempunyai actualStart dapat kehilangan tanggal mulai ketika ditautkan ke batch yang belum dimulai. Status pekerjaan ikut kembali menjadi belum mulai. | Tanggal aktual yang sudah tercatat diperiksa bersama progres sebelum hubungan pertama disimpan. Data harus cocok; penolakan mempertahankan pekerjaan, versi proyek dan audit. Batch yang sudah terhubung tetap bisa memperbarui realisasi sesuai aturan yang berlaku. |
| Duplikat revisi BoQ | Manual, impor dan refresh kebutuhan dapat mengaku sukses atau membuka revisi SUPERSEDED yang sudah tidak dapat disetujui, karena pencarian sourceHash tidak memeriksa status hasil. | Hanya duplikat DRAFT/APPROVED yang diakui sebagai retry. Revisi historis yang tidak aktif menghasilkan pesan jelas tanpa tautan review yang tidak dapat dipakai. Percobaan ulang yang sah tetap diterima walau expectedVersion asli sudah lebih lama. Baseline, material dan budget tetap utuh. |

Pemeriksaan tambahan terhadap graph dependency dan versi izin tidak menemukan masalah baru yang bisa direproduksi pada cakupan ini.

## Validasi

- Regresi sesi menjalankan modul produksi login dan session dengan I/O sintetis, mencakup perubahan akun di antara verifikasi dan penyimpanan, penetapan cookie setelah commit, serta pencabutan sesi sebelum permintaan berikutnya.
- Regresi tanggal menjalankan kedua action master, termasuk pergantian hari bisnis; penolakan tidak membuat proyek atau mengubah status menjadi Closed.
- Regresi hubungan Time Plan mencakup pekerjaan 0% yang sudah mulai, tanggal yang tidak cocok, impor realisasi pada pekerjaan yang belum dimulai, dan pembaruan batch yang sudah terhubung.
- Enam regresi BoQ memakai validator/parser/action aktual untuk status historis dan aktif pada tiga jalur. Pencatatan checksum sumber impor yang sudah berlaku dipertahankan; baseline/material/budget dan audit persetujuan tidak diubah oleh duplikat.
- Seluruh 183 unit/regression tests, build produksi/TypeScript dan lint berkas terkait lulus.
- Regresi HTTP alur aplikasi mencakup izin, BoQ/budget, gudang, penutupan, tanggal aktual masa depan, hubungan Time Plan 0% yang sudah mulai, invoice/pembayaran dan ekspor BOD/customer. Pemeriksaan tanggal fixture memakai tanggal kalender dari database agar tidak bergeser oleh zona waktu mesin penguji.
- Pengujian HTTP akun diulang terarah untuk memeriksa pengalihan setelah ganti password: sesi lama berakhir, credential lama ditolak, credential baru mendapat tepat satu sesi dan dapat membuka dashboard. Data akun pada pemeriksaan ini sepenuhnya sintetis.

Pengujian transaksi berjalan pada fixture terisolasi. Password akun produksi, tanggal proyek, nilai BoQ dan data bisnis tidak diisi atau diubah oleh audit. Tidak ada migrasi, dependensi atau perubahan peran/izin baru.
