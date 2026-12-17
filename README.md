# Project Control Center

PM-Project_rev — Data Base Project Manager.

Dashboard operasional untuk memonitor portfolio project, BoQ, material, production, FAT, delivery, site work, finance, milestone, action item, dan dokumen proyek.

## Arsitektur

- Next.js 16 App Router + TypeScript
- Tailwind CSS 4 dan komponen UI internal
- PostgreSQL (direkomendasikan Supabase)
- Prisma ORM dengan PostgreSQL driver adapter
- Username/password login, bcrypt hash, server-side session, secure HTTP-only cookie
- Supabase Storage private bucket dengan signed direct-upload untuk BoQ, PDF, foto progress, FAT, DO, dan BAST
- Leaflet + OpenStreetMap untuk peta lokasi proyek
- Vercel untuk preview dan production deployment

## Menjalankan secara lokal

Persyaratan: Node.js 22.18+ dan pnpm 11.19.

1. Salin `.env.example` menjadi `.env`.
2. Isi `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, dan konfigurasi Supabase.
   Gunakan `APP_TIME_ZONE="Asia/Jakarta"` agar overdue dan milestone mengikuti hari kerja WIB.
3. Buat atau kunci bucket private sesuai batas MIME/ukuran dari `.env`:

   ```bash
   pnpm storage:configure
   ```

4. Instal dependency dan siapkan database:

   ```bash
   pnpm install
   pnpm db:generate
   pnpm db:deploy
   pnpm db:seed
   ```

5. Jalankan aplikasi:

   ```bash
   pnpm dev
   ```

Untuk melihat UI tanpa database pada mesin development, set `DEMO_MODE="true"`. Flag ini sengaja diabaikan saat `NODE_ENV=production`.

Mode demo bersifat read-only. Tombol dan form dapat dipreview, tetapi server menolak seluruh mutation agar user demo palsu tidak pernah dipakai sebagai foreign key database.

## Project register

Halaman `/projects` sudah memakai query PostgreSQL nyata dengan fallback demo lokal. Fitur yang tersedia:

- pencarian dan filter health, status, serta phase;
- tampilan table desktop dan card mobile;
- export CSV yang dilindungi dari formula injection;
- create dan edit melalui Server Actions tervalidasi Zod;
- nilai uang berbasis `Decimal(18,2)`, validasi jadwal, koordinat berpasangan, dan closed-state invariant;
- optimistic locking menggunakan `updatedAt` untuk mencegah lost update;
- soft archive dan audit log dalam transaksi yang sama;
- Dashboard membaca portfolio, finance, milestone, alert, material readiness, dan marker map dari scope project yang sama.

## BoQ import dan approval baseline

Halaman `/boq` menyediakan [template Excel](public/templates/boq-import-template.xlsx), preview validasi, riwayat revisi per project, dan approval baseline. Alurnya:

1. Pilih project, lalu unggah file `.xlsx` atau `.csv` (maksimum 5 MB dan 1.000 item). File dibaca di browser untuk memilih sheet, memetakan kolom, dan menampilkan error per baris sebelum dikirim.
2. Saat import dikonfirmasi, file asli diunggah langsung ke bucket private Supabase melalui signed URL. Server mengunduh dokumen berstatus `READY`, membaca sheet terpilih, lalu memvalidasi ulang data sebelum menyimpan revisi `DRAFT`. Data preview dari browser tidak dipercaya sebagai sumber akhir.
3. Import identik pada project yang sama dideteksi dari hash isi BoQ dan tidak membuat revisi duplikat. Revisi Draft sebelumnya menjadi `SUPERSEDED`; baseline `APPROVED` yang sedang berlaku tidak berubah sampai ada approval baru.
4. `ADMIN` dan `PROJECT_MANAGER` dapat menyetujui Draft. Approval menjadikan revisi tersebut baseline `APPROVED`, menggantikan baseline lama, dan menyinkronkan item bertipe `MATERIAL` ke Material Register dalam satu transaksi.

Kolom wajib: `Item No`, `Item Type`, `Description`, `Unit`, `Quantity`, dan `Unit Price`. `Item Code` wajib dan unik untuk item `MATERIAL`; `Item Type` harus `MATERIAL`, `SERVICE`, atau `OTHER`. `Quantity` harus positif (maksimum empat desimal), sedangkan `Unit Price` non-negatif (maksimum dua desimal). Header boleh berada dalam 30 baris pertama. Formula pada kolom input, baris/kolom tersembunyi, dan merged cell pada area data ditolak. `Line Total` dihitung ulang oleh server dari kuantitas dan harga satuan, bukan dipercaya dari file.

`ADMIN` dan `PROJECT_MANAGER` dapat mengimpor ke seluruh project; `VIEWER` hanya dapat membaca sesuai izin. Mode demo mengizinkan preview tetapi tidak menyimpan file, revisi, atau approval. File sumber BoQ mengikuti otorisasi dokumen project dan tidak dibuka sebagai URL publik.

**Hapus item yang salah:** tombol Hapus tersedia pada rincian BoQ (`/boq`) dan material baseline aktif (`/boq/materials`) untuk Admin/Project Manager. Isi alasan dan konfirmasi untuk membuat revisi Draft tanpa item terpilih, kemudian periksa serta Approve baseline. Revisi lama, material historis, dokumen, biaya aktual, dan mutasi gudang tetap tersimpan; tidak ada penghapusan permanen atau pengembalian stok otomatis. Budget dan daftar material aktif baru berubah setelah approval. Item dengan jumlah dipesan/diterima/terpasang/pengeluaran gudang yang masih positif harus dikoreksi terlebih dahulu; approval memeriksa kembali kondisi tersebut. Koreksi item terakhir menghasilkan Draft kosong dengan budget Rp 0 yang harus disetujui secara eksplisit. Permintaan ulang tidak menggandakan revisi, dan halaman lama atau Draft lain yang belum selesai akan menghasilkan pesan konflik.

Koreksi juga tersedia untuk proyek **Closed** agar kesalahan BoQ dapat diperbaiki tanpa membuka kembali pekerjaan. Status penyelesaian, milestone, PO, invoice, dan biaya aktual tetap tersimpan; hanya baseline BoQ serta budget yang diperbarui setelah approval.

## Material Register

Halaman `/materials` menampilkan kebutuhan material dari baseline BoQ yang telah disetujui, kuantitas ordered/received/installed, supplier, nomor PO, tanggal kebutuhan/ETA, status, dan indikator shortage/late ETA. Admin dan Project Manager dapat memperbarui progress material pada seluruh proyek; Viewer membaca sesuai izin. Perubahan memakai validasi server, optimistic locking, dan audit log.

Saat baseline baru disetujui, material dicocokkan berdasarkan kode yang dinormalisasi. Kebutuhan, deskripsi, satuan, dan tautan BoQ diperbarui; data operasional seperti supplier, PO, dan pergerakan kuantitas yang sudah tercatat dipertahankan. Item yang hilang dari baseline baru dinonaktifkan, bukan dihapus. Approval ditolak bila satuan material yang sudah bergerak berubah atau kebutuhan baru lebih kecil daripada kuantitas yang sudah diterima/terpasang; rekonsiliasi harus dilakukan terlebih dahulu.

Jika revisi baseline menaikkan kebutuhan, status `RECEIVED`/`INSTALLED` otomatis kembali ke `PARTIAL` bila kuantitas sebelumnya tidak lagi memenuhi kebutuhan. Pengguna juga dapat menandai `SHORTAGE` secara eksplisit ketika received quantity masih di bawah kebutuhan.

## Stok Gudang

Modul **Stok Gudang** (`/warehouse`) tersedia untuk Admin/Project Manager. Tambahkan SKU dan saldo awal melalui Barang masuk; pengambilan yang dikonfirmasi untuk material BoQ approved mengurangi stok dan menambah received material proyek secara atomik. Retur mengembalikan sisa barang ke gudang. Kode/satuan harus sesuai, stok tidak boleh negatif, dan percobaan ulang transaksi tidak menggandakan saldo. Lihat [panduan gudang](docs/warehouse.md).

## Production, FAT, Delivery, Site Work, dan Action Center

Keempat halaman operasional kini memakai milestone PostgreSQL: buat paket pekerjaan/pemeriksaan, tetapkan PIC dan target selesai, lalu perbarui progress serta hasilnya. Milestone ini juga menjadi sumber jadwal dashboard. Progress keseluruhan project tetap ditetapkan PM di Project Register sesuai bobot pekerjaan perusahaan.

- Status selesai wajib memiliki progress 100%. Pembaruan memakai pemeriksaan versi dan audit log.
- FAT, Delivery, dan BAST harus memiliki nomor referensi serta dokumen pendukung berstatus READY sebelum selesai. Simpan milestone awal, unggah dokumen pada detail, lalu tandai selesai.
- Punch list dapat dibuat pada milestone dan diselesaikan dari detail atau Action Center. Milestone dengan punch list terbuka tidak dapat ditutup.
- BAST menunggu seluruh milestone instalasi selesai. Penutupan BAST tidak otomatis menutup project; Admin mengonfirmasi status CLOSED di Project Register.
- Foto dan dokumen pendukung disimpan pada private storage. Unduhan memeriksa ulang akses project.

## Finance, Reports, dan Settings

Projects menyediakan **Rincian pesanan proyek**: beberapa barang/jasa dengan kode, nama, jumlah, satuan, dan site. Rincian memakai paket pekerjaan yang sama dengan Project Hub; realisasi selesai mengikuti seluruh tahap wajib (Delivery memakai jumlah diterima), bukan asumsi dari status Closed. Jumlah dengan satuan berbeda tetap ditampilkan terpisah. Admin/Project Manager dapat melengkapi metadata pesanan proyek Closed tanpa mengubah status atau progresnya. Satuan dikunci setelah dipakai pada realisasi atau riwayat BoQ, dan jumlah tidak boleh kurang dari alokasi batch.

Input manual BoQ menyediakan dasar **Total kebutuhan proyek** atau **Per unit pesanan**. Satu baris material dapat menjumlahkan kontribusi beberapa pesanan sehingga SKU tidak ganda. Alokasi per unit menyimpan snapshot jumlah/satuan pesanan; perkalian kuantitas harus tepat hingga empat desimal dan HPP dihitung hingga dua desimal. BoQ lama dan impor Excel tetap total proyek. Perubahan jumlah pesanan menandai kebutuhan yang kedaluwarsa; **Buat revisi kebutuhan** menghasilkan Draft baru untuk diperiksa. Baseline, kebutuhan material, dan budget baru berubah setelah approval, sementara stok gudang mengikuti konfirmasi pengambilan yang sudah ada. Jalankan migrasi `20261217090000_boq_order_quantity_basis` sebelum merilis kode ini.

Finance menyediakan ledger biaya per project, kategori, tanggal transaksi, nomor invoice/referensi, serta uraian. Posting biaya memperbarui actual cost dalam transaksi yang sama. Nominal memakai Decimal; request duplikat tidak menggandakan biaya. Saldo actual sebelum migrasi dipertahankan sebagai opening balance. Setelah ledger tersedia, actual cost tidak boleh ditimpa melalui Project Register.

Halaman PO Customer menampilkan nilai PO Closed sebelum PPN dan nominal PPN Closed secara terpisah. Closed mengikuti PO bernomor berstatus Selesai, terpisah dari status proyek. Ringkasan hanya memakai data yang dapat diakses pengguna dan nominal PPN tersimpan; seluruh nilai rupiah ditampilkan penuh dengan presisi desimal.

Admin dan Project Manager dapat memperbarui PO/budget/forecast dan membatalkan biaya dengan alasan. Pembatalan tetap disimpan dalam ledger serta audit log. Forecast di bawah actual ditandai untuk ditinjau.

Reports menghasilkan PDF dan Excel di server untuk portfolio, material aktif, milestone, dan ledger. Filter tanggal milestone mengikuti planned finish; ledger mengikuti spent date. Portfolio/material adalah snapshot saat ekspor. Batas 5.000 baris per ekspor. Nilai Excel yang melampaui presisi 15 digit disimpan sebagai teks agar nominal tidak berubah. PDF memakai font Latin; karakter di luar cakupan font ditandai dan tersedia utuh di Excel.

Reports juga menyediakan **Laporan Direksi (BOD)** dengan mode presentasi web, PDF 16:9, PowerPoint berisi teks/tabel/grafik yang dapat diedit, dan Excel seluruh detail. Pilih tahun aktivitas dan semua proyek atau satu proyek. Tahun membatasi grafik aktivitas PO dan ledger biaya; status, budget, actual, forecast, dan piutang tetap kondisi terkini pada waktu penerbitan. Unduhan mengambil snapshot terbaru, sehingga dapat berbeda dari pratinjau yang dibuka lebih awal.

Tab **Progress Customer** di Reports menyediakan laporan terpisah untuk satu customer, dengan pilihan semua proyek customer tersebut atau satu proyek. Laporan mencakup PO Open/Diproses, proyek Done, grafik status, progres Fabrication/FAT/Delivery/Site work, dan milestone berikutnya. PO Closed mengikuti status PO Selesai; proyek Done mengikuti status proyek Selesai. Progres tahap memakai Time Plan aktif berbobot 100%; data yang belum tersedia ditandai, tanpa dianggap selesai. Laporan tersedia sebagai PDF, PowerPoint yang dapat diedit, Excel rinci, dan presentasi web. Pembuatan laporan hanya untuk Admin/Project Manager; tidak ada biaya, HPP, margin, atau catatan internal dalam query maupun hasil laporan customer. Laporan adalah kondisi terkini pada waktu dibuat dan dibagikan manual setelah preview.

Bagian komersial dilengkapi daftar rinci PO Customer, SPH, dan Invoice setelah ringkasan masing-masing. Tombol **Daftar PO Customer**, **Daftar SPH**, dan **Daftar Invoice** membuka halaman pertama daftar tersebut. Identitas dokumen, nama proyek/customer, tanggal, status, serta nilai ditampilkan dalam tabel terpisah agar tetap terbaca; seluruh daftar berlanjut ke halaman berikutnya tanpa pemotongan. Rincian SPH mencakup relasi ke beberapa PO, sedangkan invoice memisahkan nilai tagihan, pembayaran sah, dan sisa tagihan. Daftar yang sama ikut pada PDF/PowerPoint dan lembar detail Excel. Nilai rupiah ditampilkan penuh.

Ringkasan mencakup kesehatan proyek, status dan grafik PO Customer bulanan, keuangan, collection invoice, tahap pekerjaan, BoQ/HPP, material, gudang, quotation, target tim, serta usulan tindak lanjut. Lampiran mencakup seluruh proyek dalam scope. Setiap dataset memiliki batas 5.000 baris dengan pesan untuk mempersempit filter, bukan pemotongan diam-diam. Gudang dan pipeline SPH perusahaan tidak dimasukkan ke laporan satu proyek. Piutang perusahaan mempertahankan invoice historis proyek yang diarsipkan. Forecast nol dianggap belum lengkap; gross margin hanya dihitung pada PO terkonfirmasi non-cancelled dengan forecast positif, disertai cakupannya. Data berasal dari satu transaksi RepeatableRead, tanpa perubahan stok atau transaksi bisnis. Laporan BOD dan seluruh ekspor hanya tersedia bagi Admin/Project Manager; respons unduhan private/no-store. Pembuatan file menggunakan pustaka gratis tanpa layanan presentasi berbayar.

Settings menyediakan pembuatan akun, aktivasi/nonaktivasi, membership project, pengaturan izin Viewer, perubahan password sendiri, dan 50 audit log terakhir. Admin dan Project Manager dapat mengelola Settings. Nonaktivasi akun dan perubahan password mencabut sesi. Menu mobile menyediakan akses ke seluruh modul.

Target Tim menyediakan tombol **Hapus** untuk Admin/Project Manager pada kartu mingguan dan backlog, termasuk target proyek Closed/Cancelled. Alasan dan konfirmasi wajib; record serta snapshot audit tetap disimpan, sementara papan, ringkasan dashboard, Project Hub, WhatsApp, dan laporan mengecualikannya. Migrasi `20261214050631_daily_target_soft_delete` menambahkan kolom nullable `DailyTarget.deletedAt`; jalankan `pnpm db:deploy` sebelum merilis kode ini. Penambahan kolom tidak mengubah status, realisasi, atau target yang sudah ada.

## Database dan akses

Schema berada di `prisma/schema.prisma`. Fondasi akses menyediakan tiga role:

- `ADMIN`: seluruh project dan pengaturan sistem.
- `PROJECT_MANAGER`: akses penuh yang sama dengan Admin pada semua proyek dan modul, termasuk proyek baru, komersial, dokumen, laporan, pengelolaan akun dan izin Viewer.
- `VIEWER`: hanya baca; proyek/PO terlihat secara default dan modul sensitif mengikuti izin per akun/per proyek.

`ADMIN` dan `PROJECT_MANAGER` dapat membuat project, mengubah master/finance/assignment, mengarsipkan project, dan mengunggah dokumen. Viewer tetap read-only. Self-deactivation dan penonaktifan Admin terakhir tetap ditolak.

Assignment `projectManagerId` mencatat penanggung jawab, bukan pembatas akses bagi Admin/PM. Kedua role otomatis memiliki akses penuh tanpa membership. Pembatasan Viewer tetap melalui izin Viewer. Kebijakan peran terpusat di `lib/auth/roles.ts`.

Nilai uang dan kuantitas menggunakan tipe `Decimal`, bukan floating point. Dokumen tersimpan sebagai object private; database hanya menyimpan metadata dan object key. Endpoint download menghasilkan signed URL berumur 60 detik setelah otorisasi project diperiksa.

Upload memakai alur dua fase agar file besar tidak melewati batas body Vercel Function:

1. Client mengirim metadata kecil ke `POST /api/documents/upload` dan menerima signed upload URL.
2. Client mengunggah file langsung ke Supabase Storage menggunakan URL/token tersebut.
3. Client memanggil `POST /api/documents/{id}/complete`.
4. Server memverifikasi ukuran dan MIME object sebelum mengubah status dokumen menjadi `READY`.

## Deployment GitHub → Vercel

Repository tujuan: [rikkyfebriana-afk/PM-Project_rev](https://github.com/rikkyfebriana-afk/PM-Project_rev).

Status bootstrap Supabase dan langkah baseline Prisma wajib sebelum migrasi berikutnya tersedia di [panduan aktivasi](docs/supabase-activation.md). Untuk project yang sudah di-bootstrap lewat MCP, jangan langsung menjalankan `db:deploy` sebelum menyelesaikan baseline pada panduan tersebut.

Jika build Vercel sebelumnya gagal dengan `ERR_INVALID_URL` pada `app/layout.tsx`, periksa `APP_URL`: nilainya harus URL lengkap seperti `https://nama-project.vercel.app`, bukan string kosong. Metadata kini menggunakan domain production/deployment dari Vercel sebagai fallback ketika nilai itu kosong atau tidak valid. Fallback ini hanya untuk metadata, bukan pengganti konfigurasi database, storage, atau pemeriksaan kesiapan production.

1. Push repository ini ke repository GitHub private.
2. Import repository tersebut di Vercel sebagai project Next.js.
3. Tambahkan seluruh variable dari `.env.example` pada Vercel Environment Variables. Jangan tambahkan `DEMO_MODE=true` ke production.
4. Gunakan pooled connection string Supabase dengan `sslmode=require` untuk `DATABASE_URL` dan direct connection string ber-SSL untuk `DIRECT_URL`.
5. Jalankan migrasi database secara terkontrol sebelum production release:

   ```bash
   pnpm db:deploy
   ```

6. Deploy. Build command default sudah menjalankan `prisma generate` lalu `next build`.

Migrasi `20260914000100_boq_import_metadata` menambahkan metadata sumber/approval BoQ, tipe item, serta constraint dan index Material Register. Jalankan `pnpm db:deploy` terhadap database target **sebelum** merilis kode yang menggunakan skema baru. Untuk upload BoQ, pastikan `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, dan `MAX_UPLOAD_BYTES` terisi. Jalankan `pnpm storage:configure` terhadap project Supabase target; bucket harus tetap private. Batas bucket boleh lebih besar untuk dokumen umum, tetapi import BoQ tetap dibatasi 5 MB oleh aplikasi.

Migrasi `20260920000100_operations_finance` menambahkan metadata operasional, relasi punch list, dan ledger biaya. Sebelum deployment jalankan `pnpm deploy:check`; setelah konfigurasi lengkap, `pnpm deploy:check -- --live` memeriksa koneksi PostgreSQL dan private bucket tanpa menampilkan secret. Gunakan `.env.example` sebagai daftar variable; masukkan nilai production ke Vercel. Jangan gunakan data uji atau kredensial smoke test pada deployment.

GitHub Actions pada `.github/workflows/ci.yml` menjalankan lint, tests, production build, dan HTTP acceptance tests setiap push/pull request. Pengujian migrasi menggunakan PostgreSQL WASM lokal sementara (PGlite), bukan database deployment. Fixture mengatur `DATABASE_POOL_MAX=1` karena PGlite hanya mempunyai satu backend; pool aplikasi tetap 5 koneksi bila tidak dikonfigurasi. Setelah build, `pnpm test:e2e` menguji login, hak akses, milestone, punch list, ledger biaya, serta unduhan PDF/Excel secara otomatis. Untuk pemeriksaan manual, `pnpm test:server` menyediakan aplikasi uji terisolasi di localhost:3001 dengan data sintetis di memori; data hilang ketika proses dihentikan.

Branch yang disarankan:

- `main`: production dan protected branch.
- `development`: integration/preview.
- `codex/*`: perubahan terisolasi sebelum pull request.

## Security checklist

- `.env` dan service role key tidak pernah masuk Git; hanya `.env.example` yang disimpan.
- Password di-hash dengan bcrypt cost 12 dan tidak pernah disimpan dalam bentuk plaintext.
- Session token dibuat secara acak, hanya hash token yang disimpan di database.
- Cookie production menggunakan `HttpOnly`, `Secure`, `SameSite=Lax`, dan prefix `__Host-`.
- Akun dikunci sementara setelah lima kegagalan login beruntun.
- Route workspace memverifikasi session di server; proxy hanya menjadi pemeriksaan awal.
- Bucket dokumen wajib private dan service role key hanya boleh digunakan di server.
- Upload tidak melewati Function Vercel, dibatasi tipe dan ukuran, diberi nama object acak, diverifikasi setelah tersimpan, dicatat dalam audit log, serta diperiksa berdasarkan akses project.
- Server memvalidasi ulang file BoQ private yang telah terunggah; preview browser saja tidak dapat membuat baseline atau mengubah material.
- Production sebaiknya mengaktifkan branch protection, Vercel deployment protection untuk preview sensitif, backup database, dan key rotation berkala.

## Batasan tahap ini

- Import BoQ menerima `.xlsx` dan `.csv`; format Excel lama `.xls`, macro-enabled `.xlsm`, dan workbook berpassword belum didukung.
- Preview menampilkan maksimum 100 item sekaligus, tetapi seluruh item dalam batas 1.000 baris tetap divalidasi.
- Riwayat BoQ pada halaman menampilkan seluruh baseline aktif serta 100 revisi `SUPERSEDED` terbaru di portofolio; penghitung total revisi tetap mencakup seluruh data.
- Rekonsiliasi material yang berkonflik masih harus ditangani melalui data sumber/operasional sebelum baseline baru dapat disetujui; belum ada workflow otomatis untuk menyatukan kode material yang berubah.
- Deployment live tetap memerlukan repository yang dapat ditulis, database PostgreSQL, private Supabase bucket, serta akses project Vercel. Pengujian lokal tidak membuktikan konektivitas/konfigurasi production.
- Versi awal memakai update progress kumulatif, bukan work-order manufacturing, serial-number logistics, sistem akuntansi, atau tanda tangan elektronik tersertifikasi.

## Perintah utama

```bash
pnpm dev          # development server
pnpm lint         # ESLint
pnpm test         # project validation tests
pnpm build        # Prisma generate + production build
pnpm db:generate  # regenerate Prisma client
pnpm db:migrate   # create/apply a new development migration after schema changes
pnpm db:deploy    # apply committed migrations in target environment
pnpm db:seed      # create/update the initial admin
pnpm storage:configure # create/update the private Supabase bucket policy
```
