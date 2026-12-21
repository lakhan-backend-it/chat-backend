# Direct chat API

Express 5, strict TypeScript, PostgreSQL via Prisma and Firestore via Firebase Admin.

## Local setup

Use Node 24.12+ and Docker Compose. For the official Firestore emulator install Firebase CLI and JDK 21. From PowerShell run

```powershell
npm ci
Copy-Item .env.example .env
docker compose up -d
npm run migrate
npm run seed
firebase emulators:start --only firestore --project demo-chat
```

In another terminal run `npm run dev`. The demo binds to 127.0.0.1 and trusts the numeric `x-user-id` header. Use the IDs printed by the seed command. The emulator loses messages on restart unless you configure persistence. PostgreSQL data persists in a Docker volume.

## Example

```powershell
$url = 'http://127.0.0.1:3000'
$a = @{'x-user-id'='1'}
$b = @{'x-user-id'='2'}
$chat = Invoke-RestMethod "$url/chat/create" -Method Post -Headers $a -ContentType application/json -Body '{"userAId":1,"userBId":2}'
$base = "$url/chat/$($chat.chatId)"
$msg = Invoke-RestMethod "$base/message/send" -Method Post -Headers $a -ContentType application/json -Body '{"senderId":1,"text":"Hello"}'
Invoke-RestMethod "$base/messages?limit=50" -Headers $b
Invoke-RestMethod "$base/message/$($msg.messageId)/read" -Method Post -Headers $b -ContentType application/json -Body '{"userId":2}'
Invoke-RestMethod "$base/lastseen" -Method Post -Headers $b -ContentType application/json -Body (@{userId=2;messageId=$msg.messageId}|ConvertTo-Json)
Invoke-RestMethod "$url/user/2/chats" -Headers $b
```

## Behavior

- Chat creation returns the same chatId for either participant order. A unique pair key and transactional membership inserts handle competing requests.
- POST send accepts 1–4000 trimmed characters and returns HTTP 201 with messageId and createdAt.
- GET messages returns the latest page in chronological order. Pass nextCursor as cursor for older pages until null. Limit defaults to 50 and caps at 100. One extra document detects the next page. The cursor includes full timestamp precision and document ID.
- Only the recipient can mark a message read. The first readBy and readAt are stored on the message. Last seen is independent and only advances. Both endpoints return 204.
- PostgreSQL controls membership. Firestore paths are chats/{chatId}/messages/{messageId} and chats/{chatId}/lastSeen/{userId}. Keep database and Firestore environments paired to avoid reusing chat IDs against old messages.
- GET /user/:userId/chats returns { chats, nextCursor } in descending chat ID order. Use ?limit=20&cursor=101 to request IDs below 101. The default is 50 and maximum is 100. Continue until nextCursor is null.
- For retry safety include a new UUID as clientMessageId on each logical send. Reuse it for retries within the same chat and sender. The first write returns 201. Identical trimmed text returns 200 with the original message ID. Different text returns 409 IDEMPOTENCY_CONFLICT. Omitting the key creates a new message every time. Treat all message IDs as opaque.
- Errors include an error code and requestId matching the X-Request-Id response header. Logs record route, status and elapsed milliseconds. Set LOG_LEVEL=warn to suppress routine requests.

## Postman

Import chat.postman_collection.json. Set collection variables a and b to the local seed IDs. Run the requests in order. Scripts save chatId and messageId. The collection uses demo headers only.

## Verification

Run `npm run build` and `npm test`. Run `npm run integration` with a dedicated migrated demo database and running emulator. It creates test users, chats and messages and leaves them for inspection.

The build regenerates Prisma Client. Use `npm run generate` after schema changes and `npm run typecheck` for a separate strict check. Run `npm run load` in the same isolated environment for 10 concurrent workers alternating 50 sends and 50 reads total after warmup. This measures local HTTP and database behavior with demo authentication. The script leaves its test data in place.

Review firestore.indexes.json before deployment. Exemptions apply to all messages collections in the project and assume no filtering on text, senderId, readBy or readAt. The timestamp index remains enabled.

## Deployment

Set NODE_ENV=production, DEMO_MODE=false, DATABASE_URL and FIREBASE_PROJECT_ID. Unset FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST. Use Application Default Credentials or point GOOGLE_APPLICATION_CREDENTIALS at a service account file outside the repository. Restrict direct Firestore clients with the supplied rules. Provision User rows with the matching Firebase Auth uid and name. User registration is outside this API.

Send a Firebase ID token in the Authorization header using the Bearer scheme. Body IDs must match the caller for sender and reader operations. Apply migrations, run `npm run build` and `npm start`. The IP rate limit is process-local. Configure a shared limiter and trusted proxy settings before running multiple instances behind a load balancer.

## Groups and message changes

Apply the 002_groups migration with `npm run migrate` and regenerate Prisma Client with `npm run generate` before starting development. Existing direct chats retain their IDs. The authenticated identity determines the owner or sender. Use the same authentication headers as above.

| Method | Path | JSON body | Permission |
|---|---|---|---|
| POST | /chat/group | {"name":"Team","memberIds":[2,3]} | Creator becomes owner automatically |
| PATCH | /chat/:chatId/group | {"name":"New team"} | Owner |
| POST | /chat/:chatId/members | {"userId":4} | Owner |
| DELETE | /chat/:chatId/members/:userId | none | Owner removes a member or a member leaves |
| PATCH | /chat/:chatId/message/:messageId | {"text":"Updated"} | Original sender, still a member |
| DELETE | /chat/:chatId/message/:messageId | none | Original sender, still a member |

Group creation returns 201 with chatId. Other changes return 204. Group names must be 1 to 100 trimmed characters. A new group needs at least one other user. Groups support up to 100 current members including the owner. The owner cannot leave. New members can see earlier history. Removed members lose access on subsequent requests. List chats includes type GROUP, name and ownerId for groups. Use the existing send, list, read and lastseen routes. Group receipts map user IDs to ISO timestamps.

Edits preserve original ordering and prior receipts. An edited message includes editedAt. Deletion replaces content with empty text and deletedAt, retaining sender, ID and original time for pagination and last seen. Repeated deletes succeed. Editing or acknowledging a deleted message returns 410. Retrying an original keyed send after editing preserves the edit. Retrying it after deletion returns 410.

For the Postman group examples set c to a third seeded user ID. Run the collection in order.
