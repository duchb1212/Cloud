# Môi trường local và cách chạy LinguaLive

Frontend, application API, database và OCR chạy trên máy; chưa deploy AWS. Không cần Docker cho cấu hình local hiện tại. Các hợp đồng vẫn **0.1.0-draft.1 / DRAFT**, xem [quyết định](../contracts/decisions.md), [hướng dẫn tích hợp](CT-02-INTEGRATION-GUIDE.md) và [kế hoạch](TIEN-DO-VA-KE-HOACH-HOAN-THANH.md).

## Chạy trên macOS đã chuẩn bị dependency

Từ thư mục gốc dự án:

```bash
./scripts/dev-local start
./scripts/dev-local status
./scripts/dev-local logs
# Chỉ dùng khi muốn dừng các dịch vụ:
./scripts/dev-local stop
```

Mở **http://127.0.0.1:8443/**. [Bộ quản lý](../tools/local-dev/manage.mjs) dùng launchd của macOS để dịch vụ chạy độc lập với terminal/phiên lệnh. Không ghi cấu hình vào thư mục LaunchAgents, không thêm tự chạy khi đăng nhập. Sau logout/reboot cần chạy start lại; máy ngủ/tắt thì web local không truy cập được.

| Dịch vụ | URL/port | Lệnh chạy riêng |
| --- | --- | --- |
| Web React/Vite | http://127.0.0.1:8443 | pnpm dev --host 127.0.0.1 --port 8443 |
| Application API | http://127.0.0.1:8081 | ./scripts/dev-local-api |
| DynamoDB Local | 127.0.0.1:8000 | ./scripts/dev-db |
| OCR tiếng Nhật | http://127.0.0.1:8080 | ./scripts/dev-ocr |
| OCR tiếng Trung | http://127.0.0.1:8083 | ./scripts/dev-ocr-zh |

Không chạy lệnh riêng đồng thời với dịch vụ đã được launchd quản lý. Start gọi lại giữ nguyên tiến trình đang chạy; nếu cổng bị tiến trình ngoài chiếm thì báo lỗi, không tự kill để lấy cổng. Stop chỉ gỡ các job thuộc checkout này.

Thứ tự khởi động là DB → OCR Nhật → OCR Trung → API → web. Web/API/OCR có thể được launchd chạy lại khi thoát lỗi, với throttle 10 giây; không bảo đảm phục hồi cấu hình sai hoặc tiến trình treo. DB không tự retry/restart: đọc log và xác định nguyên nhân trước một lần chạy mới. Startup timeout báo UNCONFIRMED và giữ job gốc, không tạo instance thứ hai.

Log và plist lưu tại application-backend/.local-data/dev-services/, thư mục 0700, file 0600. Dùng logs để xem đường dẫn, rồi tail log của dịch vụ gặp lỗi. Status kiểm PID và health; riêng start còn dùng db-admin check để đọc trạng thái storage thật.

## Runtime và cài đặt trên checkout mới

- Frontend: Node 22, pnpm 10.34.3 theo [.mise.toml](../.mise.toml); React 19/Vite 8/Tailwind 4 theo lockfile. Không nâng dependency hoặc tái tạo lockfile trong lượt dọn source.
- Application API: Python 3.12, venv riêng, dependencies pin tại [requirements.lock](../application-backend/requirements.lock).
- DynamoDB Local 3.3.2: dùng JDK 21 đã kiểm trên workspace, [launcher loopback](../tools/local-dynamodb/LoopbackDynamo.java).
- OCR: hai venv riêng để tránh xung đột OpenCV; giữ model locks và cache offline.

Các lệnh dưới dành cho máy chưa cài, không phải lệnh cần chạy lại mỗi lần mở web:

```bash
pnpm install --frozen-lockfile
python3.12 -m venv application-backend/.venv
application-backend/.venv/bin/python -m pip install -r application-backend/requirements.lock
./scripts/setup-local-db
./scripts/setup-local-ocr
./scripts/setup-local-ocr-zh
```

Chỉ khi chưa có bảng dữ liệu, chạy DB riêng rồi init một lần:

```bash
./scripts/dev-db
# Terminal khác, chỉ cho bảng mới:
./scripts/db-admin init
./scripts/db-admin check
```

Không xóa dữ liệu cũ để cài lại. Các script không tự tải lại dependencies/model khi chạy dịch vụ; OCR kiểm model pin trước startup. Các file kiểm model trong tools/integration/ là phần cần cho startup, được giữ lại.

## Kết nối và cấu hình

Vite proxy /api, /local-auth và /local-uploads tới 127.0.0.1:8081. FE mặc định real mode, không tự fallback mock khi API lỗi. Video giữ ở browser; canvas gửi frame qua application API, worker gọi HTTP /ocr của provider nội bộ. Direct /ws của OCR không phải AWS Gateway WS.

Mẫu cấu hình: [frontend](../.env.example), [backend](../application-backend/.env.example). Backend đọc biến đã export, không tự nạp dotenv.

| Biến backend | Mặc định / ý nghĩa |
| --- | --- |
| APP_ENV / APP_HOST / APP_PORT | local / 127.0.0.1 / 8081 |
| DATA_MODE | real |
| ALLOWED_ORIGINS | http://localhost:8443,http://127.0.0.1:8443 |
| PERSISTENCE_ENABLED | Foundation mặc định 0; dev-local-api bật 1 |
| LOCAL_AUTH_ENABLED | Foundation mặc định 0; dev-local-api bật 1 |
| OCR_ENABLED | dev-local-api mặc định 1; có thể tắt khi chạy riêng API metadata |
| OCR_SERVICE_URL | http://127.0.0.1:8080 |
| OCR_CHINESE_SERVICE_URL | dev-local-api mặc định http://127.0.0.1:8083 |
| DYNAMODB_ENDPOINT / DYNAMODB_TABLE | http://127.0.0.1:8000 / lingualive-local |
| APP_DATA_DIR | application-backend/.local-data |
| CONTRACTS_DIR | Tự tìm contracts/ trong checkout |

## Dữ liệu và tài khoản

- Database: application-backend/.local-data/dynamodb/shared-local-instance.db; đây là file nhị phân, không sửa bằng trình soạn thảo.
- Objects: application-backend/.local-data/objects/; giữ frame và OCR JSON theo metadata trong DB.
- Mailbox local: application-backend/.local-data/mailbox/; xác nhận/reset mật khẩu chưa gửi email ra internet.
- Backups: application-backend/.local-data/backups/; không đưa dữ liệu cá nhân, khóa ký hoặc log vào Git.

```bash
./scripts/db-admin check
./scripts/db-admin inspect
# Xem mã xác nhận local của đúng tài khoản khi cần:
./scripts/auth-admin mailbox --email 'your-email@example.com'
```

Inspect ẩn các record xác thực/idempotency. Password lưu mã băm scrypt, không có mật khẩu gốc để xem lại. Cấp/thu hồi Admin chỉ dùng lệnh chủ máy được mô tả ở [tài khoản và phân quyền](GROUP-03-AUTH-AND-AUTHORIZATION.md), không tự chọn tài khoản để nâng quyền.

## Kiểm tra cấu hình và build còn sử dụng

```bash
./scripts/dev-api --check
./scripts/db-admin check
./scripts/dev-local status
pnpm build
node node_modules/typescript/bin/tsc --noEmit --ignoreDeprecations 5.0
```

Override TypeScript 5.0 đang dùng do tsconfig đặt ignoreDeprecations 6.0 trong khi compiler đã cài là 5.9.3; lượt dọn source không tự nâng runtime hoặc đổi config. API /health/live 200 là liveness; /health/ready vẫn có thể 503 vì toàn bộ dịch vụ chưa hoàn thành. Auth thiếu token trả 401 là đúng, không đổi thành success giả.

## Hợp đồng và phần còn thiếu

Giữ nguyên toàn bộ contracts/ và guide CT-02 nằm trong bundle: backend kiểm **159 hash** khi startup, kể cả ví dụ/fixtures. Xóa các file đó sẽ làm startup fail. Công cụ [validate-contracts](../scripts/validate-contracts) và [hướng dẫn contract](CONTRACT-TESTING.md) được giữ; không tự approve DRAFT.

Local có auth/password, storage, 42 public handlers, Solo OCR, lexicon Nhật/Trung, bộ sưu tập/ôn tập, lịch sử chữ và thống kê, room metadata/từ chung, public Admin cơ bản. Dịch câu, group media/Chime, realtime ứng dụng, recording/playback, Cognito và deployment AWS vẫn theo [kế hoạch](TIEN-DO-VA-KE-HOACH-HOAN-THANH.md). Local chạy được không chứng minh cloud đã hoàn tất.

## Tra từ thật và nguồn dữ liệu

Chuẩn bị một lần từ root:

```bash
./scripts/setup-local-lexicon
application-backend/.venv/bin/python -m pip install -r application-backend/requirements-popup.lock
./scripts/setup-popup-translation
./scripts/setup-popup-examples
```

Lệnh cài SudachiPy 0.6.10 + SudachiDict-core 20250129 theo [lock riêng](../application-backend/requirements-lexicon.lock), tải JMdict_e_examp có ví dụ từ EDRDG và CC-CEDICT từ MDBG, tạo SQLite index trong application-backend/.local-data/lexicon/. Các lệnh bổ sung cài jieba 0.42.1, CTranslate2 4.6.0, SentencePiece 0.2.1, NumPy 2.2.6; khóa setuptools 80.9.0 để tương thích jieba. Bộ dữ liệu đã chuẩn bị trên máy này; runtime tra và dịch offline, không gửi đoạn văn bản ra dịch vụ bên ngoài. Không cần chạy lại setup mỗi lần mở web.

sources.lock.json ghi SHA-256, nguồn và giấy phép; NOTICE.md giữ attribution. Nghĩa tiếng Anh gốc luôn được giữ. Bổ sung nghĩa Việt bằng model OPUS-MT/Argos en→vi 1.9 (CC BY 4.0), gắn origin translation và nhãn Dịch máy. Model khoảng 65 MB, lưu riêng trong .local-data/popup-translation, SHA-256 86957101aa4099aa9a1a7492e41987d938d3cf0fdaf4fb684c0797a9d567dd16. Cache model/gloss có giới hạn, không thay canonical entry/sense ID. Lần hover chỉ tải bản dịch và ví dụ cho từ đang mở, không dịch hàng loạt mọi từ trong mỗi frame.

Romaji được chuyển từ kana đã có, âm dài viết đầy đủ chữ; pinyin số chuyển sang dấu thanh, không suy đoán biến điệu. POS Trung là kết quả gán theo ngữ cảnh của jieba khi khớp span Unicode chính xác; giao diện phân biệt với nhãn từ điển. Các từ loại không biểu diễn được bằng enum DRAFT vẫn giữ unknown và có diễn giải rõ trong usage_note.

Ví dụ Nhật lấy từ phần example của JMdict/Tatoeba. Ví dụ Trung lấy từ 32.028 cặp câu Tatoeba do ManyThings tuyển chọn, giữ câu Anh gốc, ID và tác giả; SHA-256 corpus d606361aa7312dcdfb15ef4fc51cb1e7ed8bc2dc608a7b192626cd36e8403106. Các câu gốc có giấy phép CC BY 2.0 FR riêng, không gộp thành giấy phép JMdict CC BY-SA 4.0. Bản dịch Việt của ví dụ được gắn origin generated và nhãn dịch máy. Câu OCR hiện tại hiển thị riêng là Ngữ cảnh đang học; không tự tạo ví dụ khi nguồn không có. Các nguồn có độ phủ khác nhau nên không bảo đảm mọi mục từ đều có ví dụ riêng.

```bash
# Xác minh nguồn đã tải và dựng lại index mà không dùng mạng:
./scripts/setup-local-lexicon --offline
./scripts/setup-popup-translation --offline
./scripts/setup-popup-examples --offline
# Cập nhật dữ liệu có chủ đích, lưu bản pin mới:
./scripts/setup-local-lexicon --refresh
```

Tuân thủ điều kiện nguồn và cập nhật JMdict định kỳ. Khi thiếu dữ liệu/tokenizer, API trả 503 FEATURE_NOT_CONFIGURED; khi từ không có trong từ điển hợp lệ, API trả 200 với not_found. Không fallback sang nội dung mẫu cho OCR thật. File từ điển và dữ liệu tài khoản được lưu riêng.

Phòng học hiện có mã 8 ký tự, thành viên thật, từ chung và quyền đóng/rời phòng. Giao diện quản lý phòng báo rõ media chưa kết nối; host phải đóng phòng trước khi rời. Theo yêu cầu mới, nhóm dừng mở rộng nghiệp vụ Admin/config. Code quản trị đã có được giữ nguyên; không tự cấp thêm quyền hoặc thay đổi tài khoản.

Các vị trí sửa chức năng:

| Phần | Frontend | Backend |
| --- | --- | --- |
| Tra từ OCR và popup Yomitan | [LiveLexiconParagraph](../src/components/LiveLexiconParagraph.tsx), [OcrContent](../src/components/OcrContent.tsx), [YomitanEntry](../src/components/YomitanEntry.tsx) | [LexiconService](../application-backend/src/lingualive_api/lexicon.py), [công cụ chuẩn bị nguồn](../tools/integration/prepare_lexicon.py) |
| Từ cá nhân, bộ sưu tập, ôn tập | [SavedVocabulary](../src/components/SavedVocabulary.tsx), [ReviewCards](../src/components/ReviewCards.tsx), [useLearningApi](../src/hooks/useLearningApi.ts) | [learning](../application-backend/src/lingualive_api/learning.py), [collections](../application-backend/src/lingualive_api/collections.py) |
| Phòng, thành viên, từ chung | [RoomManagement](../src/components/RoomManagement.tsx), [API client](../src/api/learning.ts) | [rooms](../application-backend/src/lingualive_api/rooms.py), [shared_vocabulary](../application-backend/src/lingualive_api/shared_vocabulary.py) |
| Lịch sử và thống kê | [App](../src/App.tsx), [OcrContent](../src/components/OcrContent.tsx) | [learning](../application-backend/src/lingualive_api/learning.py) |
| Admin có dữ liệu thật | [LocalAdminWorkspace](../src/admin/LocalAdminWorkspace.tsx) | [administration](../application-backend/src/lingualive_api/administration.py), [local_admin](../application-backend/src/lingualive_api/local_admin.py) |
| Wiring và adapter | [API client](../src/api/learning.ts) | [integration](../application-backend/src/lingualive_api/integration.py), [local_integration](../application-backend/src/lingualive_api/local_integration.py), [persistence bundle](../application-backend/src/lingualive_api/persistence/bundle.py) |

Frontend real mode chỉ hiển thị bộ từ Nhật/Trung và bộ sưu tập người dùng đã tạo; mẫu Anh/Pháp nằm trong preview mode. Từ lưu và thẻ ôn dùng word_id để tránh nhầm từ trùng chữ ở các ngôn ngữ. Lịch sử đếm từ từ occurrence gắn với kết quả OCR; chuỗi ngày là các ngày liên tiếp có phiên học theo timezone hồ sơ, cho phép chuỗi kết thúc hôm qua. Đây không phải phép đo thời gian người dùng thực sự xem video. weekly_goal và video playback chưa có dữ liệu thật nên không dựng số liệu thay thế.

## Dọn source ngày 14/11/2026

Theo yêu cầu, đã bỏ 58 file test/harness/mock phụ, report JSON và ảnh nghiệm thu cũ (13.79 MB). Giữ code FE/API/OCR, dữ liệu, runtime/model/config, tài liệu chức năng và các file hợp đồng. Các bộ regression và script nghiệm thu đã dọn không còn là lệnh có thể chạy trong checkout này.

Trước khi xóa đã lưu source cùng tài liệu gốc vào bản sao riêng source-cleanup-20261114T161636452Z.tar.gz trong thư mục backups local. File manifest đi kèm liệt kê các đường dẫn đã xóa và hash để phục hồi có chọn lọc; không giải nén đè cả dự án khi đang có thay đổi mới. Không tạo thêm bộ test hoặc báo cáo nghiệm thu mới trong source.
