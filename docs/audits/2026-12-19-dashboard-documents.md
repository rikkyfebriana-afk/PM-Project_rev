# Audit dashboard, Target Tim dan dokumen — 19 Desember 2026

Pemeriksaan lanjutan dimulai dari rilis `e61af76`. Tiga masalah baru direproduksi menggunakan kode aplikasi dengan I/O sintetis. Perbaikan tidak membutuhkan migrasi atau layanan tambahan.

## Temuan dan perbaikan

| Alur | Masalah | Perbaikan |
| --- | --- | --- |
| Forecast GM | Dashboard menampilkan 100% pada forecast nol, memasukkan PO draft, dan menggunakan seluruh nilai PO ketika hanya sebagian forecast terisi. Aturan ini berbeda dari BOD. Finance dan register proyek juga dapat menampilkan 100% pada forecast yang belum diisi. | Helper bersama memakai nominal presisi sen dan subset PO terkonfirmasi dengan forecast positif. Forecast belum lengkap menghasilkan `null`, ditampilkan sebagai **Belum lengkap** pada dashboard, CSV, Finance dan register proyek. Dashboard menjelaskan jumlah PO aktif yang masuk perhitungan. Margin BOD tetap mengikuti cakupan seluruh laporan; dashboard tetap memakai proyek aktif. |
| Target Tim: kirim ulang formulir | Token pembuatan yang sama dengan judul, PIC, proyek, tanggal, jumlah, satuan, status atau catatan berbeda mendapat pesan sukses meski aktivitas lama tidak berubah. | Isi dibandingkan dengan snapshot audit saat pembuatan. Retry asli tetap diakui sesudah realisasi, penjadwalan ulang atau edit sah; isi baru pada token lama ditolak. Riwayat lama yang tidak tersedia hanya dapat mengakui data terkini yang cocok. Target yang sudah dihapus tetap tidak dapat dihidupkan melalui retry. |
| Verifikasi dokumen bersamaan | Dua verifikasi valid dapat menghasilkan satu sukses dan satu error 500. Respons metadata yang berbeda dan terlambat dapat mengubah READY menjadi FAILED serta menghapus file yang sudah siap. | Setelah pembacaan metadata storage, finalisasi mengunci proyek dan dokumen lalu membaca ulang status/akses. Satu intent hanya berpindah dari PENDING sekali dan diaudit sekali. Request terlambat mengembalikan status terminal terkini. Hanya pemenang penolakan PENDING→FAILED yang boleh membersihkan file; READY tidak dapat ditolak oleh respons lama. Arsip proyek atau penghapusan dokumen saat verifikasi menolak finalisasi. |

## Daftar site berdasarkan kategori

Halaman daftar site sebelumnya memanggil seluruh pembacaan dashboard, termasuk ringkasan invoice, SPH, Target Tim, stok dan milestone yang tidak dipakai tabel tersebut. Pembacaan khusus daftar site kini melewati ringkasan itu, sambil memakai proyeksi proyek, klasifikasi sembilan kategori dan perhitungan material yang sama. Akses Viewer tetap melalui dashboard terbatas miliknya.

Sebelum rilis, tiga pembacaan HTTP produksi pada `/dashboard/sites?category=active` memerlukan 5.601 ms, 3.466 ms dan 3.509 ms, median 3.509 ms. Metode mencakup jaringan dan HTML lengkap; hasil bukan jaminan waktu setiap permintaan. Pengukuran sesudah rilis dilakukan memakai metode yang sama.

## Validasi

- 169 unit/regression tests lulus, termasuk kategori tanpa query ringkasan yang tidak diperlukan, margin/cakupan/nilai besar, retry Target Tim sesudah perubahan, finalisasi dokumen paralel, metadata terlambat dan arsip/penghapusan saat verifikasi.
- Lint seluruh berkas terkait lulus.
- Build produksi/TypeScript dan seluruh regresi HTTP gabungan lulus, termasuk margin belum lengkap pada tiga halaman, retry Target Tim setelah realisasi/jadwal berubah, penutupan proyek, invoice/pembayaran, scope Viewer serta PDF/PowerPoint/Excel BOD/customer.

Pemeriksaan HTTP produksi memakai login/logout biasa dan pembacaan halaman. Tidak mengisi nilai forecast, tanggal PO, atau data bisnis secara otomatis. Storage cloud tidak dipanggil pada uji race; handler produksi dijalankan dengan fixture storage/database terisolasi.
