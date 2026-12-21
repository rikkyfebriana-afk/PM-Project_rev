# Menghapus dokumen PO Customer

Admin dan Project Manager dapat membuka **PO Customer → Detail → Dokumen PO**, memilih **Hapus** pada file yang dimaksud, lalu memilih **Ya, hapus dokumen**. Pilih **Batal** untuk menutup konfirmasi.

Penghapusan berlaku pada satu ID dokumen. Dua file dengan nama sama tetap dapat dihapus satu per satu. Jumlah dokumen dan daftar langsung diperbarui sesudah permintaan berhasil. Viewer dapat membaca dokumen sesuai izinnya, tetapi tidak memperoleh tombol atau izin hapus.

Dokumen dikeluarkan dari daftar dan tautan unduhan baru tidak dapat dibuat. Data dokumen, berkas privat dan catatan siapa yang menghapus tetap disimpan untuk audit. Tautan unduhan yang sudah diterbitkan sebelumnya berlaku paling lama 60 detik. Tidak ada fungsi pemulihan melalui tampilan saat ini.

Action hanya menerima dokumen kategori PURCHASE_ORDER berstatus READY pada proyek yang belum diarsipkan. Koreksi lampiran tetap boleh dilakukan pada proyek Closed/Cancelled. Dokumen FAT, Delivery, BAST maupun sumber BoQ memakai kategori lain dan tidak dapat dihapus melalui fitur ini.

Penguncian proyek kemudian dokumen menjaga konsistensi dengan finalisasi upload dan pengarsipan proyek. Pengulangan atau permintaan bersamaan tidak menggandakan audit. Nilai PO, PPN, status dan versi proyek tidak diubah.

Validasi: 193 unit/regression tests, build produksi/TypeScript, lint berkas terkait dan pengujian HTTP terarah pada database sintetis. Uji HTTP mencakup Admin/PM, penolakan Viewer, konfirmasi, nama file duplikat, isolasi proyek/kategori, retry bersamaan, audit, 404 unduhan/finalisasi dokumen terhapus, jumlah dokumen, serta nilai PO yang tetap sama. Pengujian tidak menghapus dokumen produksi.
