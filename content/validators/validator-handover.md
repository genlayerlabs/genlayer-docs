# Validator Handover: Upgrade With No Downtime

A validator moves from a running node (the **old node**) to a second running
node (the **new node**). The two nodes run at the same time, with the same
operator key and the same validator wallet. At each moment only one of them
signs: the old node until it is sealed, the new node after it adopts.

Use it to upgrade a validator to a new node version, or to move it to another
host, without the downtime of a stop and a start. A full node needs no
handover: see "Full node".

This guide ships with each release, beside the setup guide. It describes
each admin route that a handover uses.

> **Two ways to upgrade a validator. `--upgrade` is only for the second.**
>
> | Way to upgrade | What you do | `--upgrade` |
> |---|---|---|
> | 1. Stop and start (a short downtime) | Stop the node. Start the new version on the same data directory. | No |
> | 2. Zero downtime (this guide) | Start the new version as a second node beside the running one. It takes the validator over (seal, take, adopt). | Yes, on the node of the new version |
>
> Every other start has no `--upgrade`: a first install, a normal restart, and
> way 1. A validator that never adopted and starts with `--upgrade` signs
> nothing, so it stops validating. A node that adopted in way 2 ignores the
> flag at each later start, so its start command can keep it.

## How it works

| Time | Old node | New node |
|---|---|---|
| Before | Validates and signs | Standby: follows the chain, signs nothing |
| Handover | Sealed: signs nothing | Standby |
| After | Sealed; you stop it | Validates and signs |

1. **Standby.** The new node starts with `--upgrade`. It syncs and serves its
   APIs. Its transaction managers are closed: it reads no nonce, sends nothing,
   and takes no consensus event.
2. **Seal.** The old node stops its event intake at the last block it routed
   (the **border**), gives the duties in work a quiet time, cancels the rest,
   and closes its signers. A send in flight is never cut: the signer waits for
   it.
3. **Take.** The old node answers the **handover document**: the border, the
   nonce view of each signer, and its private records (committed votes with
   their salts, leader receipts, tribunal votes, owed duties). It records on
   disk that the document was taken, before it answers. The old node keeps
   every record: the document is a copy.
4. **Adopt.** The new node imports the records and takes the signers over with
   the exact nonce view. Then it **claims the validator on the chain**: it
   sends one small transaction of the operator, to the operator, at the next
   nonce of the operator. When the chain has mined that transaction, the new
   node validates from the block after the border. It finds the open duties
   from the chain and from the records, as a restarted node does, and
   continues them. Example: the old node committed a vote; the new node
   reveals that vote.

**The chain decides who holds the validator.** The claim is the point of no
return, not `take`. The chain mines one transaction at a nonce, so only one
node can win the claim:

- Until the claim of the new node is mined, the old node can take its
  validator back with `unseal`. It then sends a claim of its own at the same
  nonce.
- The node whose claim is mined validates. The other node gets `409` and signs
  nothing.
- A mined claim also ends the handover document: no node can adopt with it any
  more.
- A claim counts, as won or as lost, only when it is 3 blocks deep in the
  chain. The two nodes use this one rule. A claim in a newer block can still
  be replaced by a chain reorg, so no node acts on it.
- A node that reads its claim as won waits 3 seconds more, and validates only
  when the claim read as won for all of that time. In those seconds the other
  node, if a reorg just took its claim away, reads that and stops.
- A node that took the lanes of a handover and has not won its claim keeps a
  record of that on its disk. Until its claim is won, each start of it is a
  standby, with or without `--upgrade`.

The claim costs the gas of one plain transfer of the operator, for each
adoption and for each `unseal` after a `take`. The amount of the transfer goes
from the operator to the operator.

> **The handover document is encrypted.** It holds the salts of the votes the
> old node committed and has not revealed. The old node encrypts it with a key
> that only the operator key of the validator can derive, and the new node,
> which has the same operator key, opens it. You set no password for it. The
> upgrade token does not open it. A document that was changed, or that another
> operator made, does not open.
>
> Still treat it with care: give it to the new node only, do not write it to a
> log or to shared storage, and **delete it when the adoption is done**:
> `adopt` answered `200`, or `status` of the new node answers
> `"state":"validating"` with no `claim` field.
>
> A document is of no use after the adoption: the claim of the node that
> adopted is on the chain, and every node refuses the document from then on.
> A second standby that gets the same document before that loses the claim
> and stays a standby.

## Before the day of the upgrade

Do these once, on a normal day. The node reads the tokens only at its start,
so the old node needs one normal restart, with no `--upgrade`. Like any
restart, it is a downtime of some minutes (about 5 on a test host: GenVM
compiles again at each start). Do it now, on a normal day, not on the day of
the upgrade.

| Item | Requirement |
|---|---|
| Versions | The old node runs v0.6.2 or later: those versions have the handover routes. A node on v0.6.1 or older cannot be the old node of a handover: upgrade it once with a normal stop and start. |
| Tokens | Two tokens, each a long random secret (`openssl rand -hex 32`). `GENLAYERNODE_NODE_OPERATOR_TOKEN`: for `POST /snapshot` (step 1). `GENLAYERNODE_NODE_UPGRADE_TOKEN`: for every `/admin/handover/*` route; the new node needs the same value. Without a token, its route answers `401`. Put both in the environment of the old node, then restart it once as you do today. Docker: see the note below the table. |
| Identity | The same operator key and the same validator wallet address on the two nodes. The two nodes must hold the operator key in the same way (the keystore file): the key of the handover document comes from the operator key, and the new node opens the document only when it derives the same one. With operational keys: the same `operational_keys` settings; their keys are in the keystore that you copy. |
| Secrets | The new node gets the same keystore password and the same LLM and RPC keys as the old node. Docker: the new slot uses the same `.env`. |
| Gas | The operator wallet pays one plain transfer for each adoption, and one more for each `unseal` after a `take`. Keep the operator balance above 0.1 GEN, the level at which `doctor` warns. Check it with `GET /balance` on the ops port. |
| Host | Binary install: run the new node on a second host. Two binary installs on one host use the same GenVM ports (`127.0.0.1:3031`, `127.0.0.1:3032`, and the manager on `127.0.0.1:3999`). Docker: the two slots of the release `docker-compose.yaml` run on one host (see "Docker"). |
| Memory | Docker: the host runs two nodes during the upgrade, and each node sizes its GenVM work to the whole host. Give the host the memory of two nodes, and lower `genvm.sync_permits` in the config of the new slot if the host is small: its catch-up replay then takes less from the duties of the validating slot. Slot B reads `configs/node/config.yaml` of the new release directory; if `NODE_CONFIG_PATH` in `.env` is an absolute path, both slots read one file. |
| Disk | Room for the snapshot archive on the old host, and for the archive and a full data directory on the host of the new node. |
| File modes | The data directory of the new node and every directory above it are not writable by the group or by others. Otherwise the node logs `Unsafe node file` at start, and a later release refuses to start (`node.filemodes: strict`). |
| New machine (binary) | You can `ssh` and `scp` from the old machine to the new machine. You downloaded and verified the new release there (setup guide). |
| Docker host | The host runs `./bin/genlayernode` of the new release: the tarball for the host's system and CPU. |
| Data | The new node has its own empty data directory. It is filled from a `genvm` snapshot of the running old node, then the `keystore` directory of the old node is copied into it (steps 1 and 2), and its RPC client profiles (`rpc/clients`) if it has them. Nothing else: never `ops.db`, and never a snapshot of scope `all` or `ops`, which hold the records of one node. |
| Access | Each node serves its admin routes on `127.0.0.1:9155` (local only) and its ops routes on port 9153 of every interface, by default. Close port 9153 to the network with a firewall. Call the routes on the host of the node, or through a port-forward that you control. |

**Docker.** For a node that runs the release `docker-compose.yaml`, put
the two tokens in the `.env` file beside it: `GENLAYERNODE_NODE_OPERATOR_TOKEN=<a token>`
and `GENLAYERNODE_NODE_UPGRADE_TOKEN=<a token>`. Set the value on the line when
the key is there, and add the line when it is not: each key must appear once.
Then restart the active slot once: `docker compose --profile node up -d` when
slot A is active, `docker compose up -d --no-deps genlayer-node-b` when slot B
is. If you start the node with more
compose files (`-f`), give the same files to every `docker compose up` in this
guide. Run it in
the directory that your node runs from today. In the same restart, set
`NODE_DATA_PATH` in `.env` to the absolute path of your data directory, and
check that your `docker-compose.yaml` has the line `name: genlayer-node`
(`grep '^name: genlayer-node' docker-compose.yaml`): the steps in "Docker" need
both. The compose file loads `.env` into the container, and the node reads the
tokens only at its start. The steps are in "Docker".

## Procedure

These steps are for a binary install, with the new node on a second machine.
It is the install of the [setup guide](https://docs.genlayer.com/validators/setup-guide),
with a snapshot, `--upgrade` and three calls. For the release Docker Compose,
see "Docker".

- `NEW` is the `ssh` name of the new machine.
- Run each command in the directory of the node (the setup guide's
  `./<version>` directory), in a shell that has the `export` lines of the
  setup guide (keystore password, RPC key, LLM keys) and the two tokens.
- The admin and ops routes of a node answer on `127.0.0.1` of its own
  machine: call them there.

**Caution:** the new node must never start without `--upgrade` while the old
node validates: it would validate at once, and two nodes would sign for one
validator.

1. **Old machine: take a snapshot.** The old node does not stop: it reads the
   snapshot from a completed checkpoint and goes on validating. Copy the
   snapshot, the keystore and your config to the new machine (also your
   greybox file, if you use one). If the old node has RPC client profiles
   (the directory `./data/node/rpc/clients`), write `keystore rpc/clients` in
   place of `keystore` at the end of the `tar` line: the snapshot does not hold
   them, and without them every client that sends a key gets `401` from the
   new node.

   ```sh
   umask 077
   curl -fsS -X POST -H "Authorization: Bearer $GENLAYERNODE_NODE_OPERATOR_TOKEN" -H "Content-Type: application/json" \
        --data '{"scope":"genvm"}' http://127.0.0.1:9153/snapshot -o genvm-snapshot.tar.gz
   tar -C ./data/node -cf keystore.tar keystore
   scp genvm-snapshot.tar.gz keystore.tar configs/node/config.yaml configs/node/protocol-manifest.json NEW:
   shred -u keystore.tar && rm genvm-snapshot.tar.gz
   ```

2. **New machine: install the new version and put the snapshot in it.** Do the
   setup guide's "Download the node software" (steps 1 to 5, with `version`
   set to the new version) and step 2 of "Running the Node using the binary"
   (the WebDriver container). Skip "Import the Operator Key": the keystore
   comes from the old node. Then, in the new directory:

   ```sh
   mv ~/config.yaml ~/protocol-manifest.json configs/node/
   sed -i 's|^  root_dir: .*|  root_dir: ./opt/genvm/current|' configs/node/config.yaml
   ./bin/genlayernode snapshot restore ~/genvm-snapshot.tar.gz --datadir ./data/node
   tar -C ./data/node -xf ~/keystore.tar
   shred -u ~/keystore.tar && rm ~/genvm-snapshot.tar.gz
   ./bin/genlayernode doctor
   ```

   The `sed` line sets `genvm.root_dir` to `./opt/genvm/current`, the GenVM
   of the new release, as the setup guide says: your old config can name the
   GenVM of the old version. `restore` refuses a data directory that is not
   empty, so restore first and add the keystore after. If `restore` prints `this snapshot has no finalized
   root`, stop: the new node would need a sync from genesis. Delete
   `./data/node` and take a new snapshot (step 1). `doctor` must end with exit
   code 0. If the node logs `Unsafe node file` for a directory, remove the
   write right of the group and of others: `chmod go-w <directory>`.

3. **New machine: start it as in the setup guide, plus `--upgrade`.** Use a
   shell with the same `export` lines and tokens as the old node:

   ```sh
   ./bin/genlayernode run -c $(pwd)/configs/node/config.yaml --upgrade
   ```

   The log must say `Node is a standby: it validates after it adopts its
   validator`. If it says `Starting to validate from block`, press Ctrl+C at
   once: you forgot `--upgrade`, and the node signs beside the old node.

   Wait until it is synced. On both machines, read:

   ```sh
   curl -s http://127.0.0.1:9153/metrics | grep -E '^genlayer_node_synced(_block)?[ {]'
   ```

   The new node is synced when its `genlayer_node_synced` is 1 and its
   `genlayer_node_synced_block` is at most 20 blocks below the one of the old
   node, on 3 reads in a row about 10 seconds apart (20 is the node's
   `SyncLagThreshold`). Do not use
   `GET /health` for this: a node far behind is healthy while its synced block
   advances. This wait protects the adoption: `adopt` checks the chain head
   that the node sees, not how far the node replayed.

   A failure in steps 1 to 3 changes nothing on the old node, which validates
   the whole time: stop the new node, fix the cause, delete its `./data/node`,
   and start again at step 1.

4. **Hand over: two calls on the old machine, one on the new machine.** From
   `seal` to the adoption the validator has no signer: do the calls one after
   the other, with no delay.

   Old machine:

   ```sh
   umask 077
   curl -sS -w '\nHTTP %{http_code}\n' -X POST -H "Authorization: Bearer $GENLAYERNODE_NODE_UPGRADE_TOKEN" http://127.0.0.1:9155/admin/handover/seal
   curl -fsS -X POST -H "Authorization: Bearer $GENLAYERNODE_NODE_UPGRADE_TOKEN" http://127.0.0.1:9155/admin/handover/take -o handover.json
   scp handover.json NEW:
   ```

   `seal` answers `HTTP 200` and the `borderNumber`: write it down. The
   document is encrypted (see "How it works").

   New machine:

   ```sh
   curl -sS -w '\nHTTP %{http_code}\n' -X POST -H "Authorization: Bearer $GENLAYERNODE_NODE_UPGRADE_TOKEN" \
        -H "Content-Type: application/json" --data-binary @$HOME/handover.json http://127.0.0.1:9155/admin/handover/adopt
   curl -sS -H "Authorization: Bearer $GENLAYERNODE_NODE_UPGRADE_TOKEN" http://127.0.0.1:9155/admin/handover/status
   ```

   `adopt` answers `200` when the claim of the new node is 3 blocks deep. How
   long that takes depends on the blocks of the chain, not on the node:
   seconds on a chain with traffic, some minutes on a chain that makes a block
   only when a transaction comes. Then `status` must answer
   `"state":"validating"` with no `claim` field, and the log of the new node
   has `Validator adopted`, then `Starting to validate from block`.

   Other answers of `adopt`:

   | Answer | Do |
   |---|---|
   | `409` "the chain has not decided the claim of the lane yet", or "this node has not synced to the border of the seal" | Wait about 2 seconds, then call `adopt` again with the same document: the node sends no second claim. Check that the operator has gas: `curl -s http://127.0.0.1:9153/balance`. |
   | `409` "the handover document does not open" | Call `take` again on the old machine, copy the new `handover.json`, and call `adopt` again. |
   | `409` "this node is not a standby" | Read `status` on the new node. `"state":"validating"` with no `claim` field: the adoption is done. With `"claim":"lostAtFinality"`: see "Limits". |
   | `500`, or no answer | Read `status` on the new node. `"state":"validating"`: done. Otherwise call `adopt` again with the same document. |
   | Still no `200` when the `genlayer_node_synced_block` of the old node is 10 blocks past the border | Use "The way back". |
   | Any other answer, or `seal` or `take` failed | Use "The way back". |

5. **Old machine: stop the old node (Ctrl+C).** Do it only after `adopt`
   answered `200`, or `status` of the new node answered `"state":"validating"`
   with no `claim` field. Then delete the document on both machines
   (`shred -u handover.json` on the old one, `shred -u ~/handover.json` on
   the new one), and point your monitoring (metrics on port 9153,
   logs) and your RPC traffic at the new machine.

   Do not start the old node again, and keep its `./data/node`: it holds the
   seal. If the old node is started again on it, it comes up as a standby and
   signs nothing. If `unseal` was called on the old node after `take`, keep
   that directory until the log of the node that validates has `The chain
   confirms the claim of this handover`: after a deep chain reorg the old node
   can be the one the chain gives the validator to (see "Limits"), and only
   its data directory can take it.

The upgrade is complete. The new node keeps `--upgrade` in its start command:
after its adoption it ignores the flag at each start. You can remove it at a
later restart that you do anyway. Do not restart the new node only for this.

### The state of a node

On the machine of the node:

```sh
curl -sS -H "Authorization: Bearer $GENLAYERNODE_NODE_UPGRADE_TOKEN" http://127.0.0.1:9155/admin/handover/status
```

```json
{"state":"sealed","borderNumber":1234567,"borderHash":"0x..."}
```

| `state` | Meaning | What the node can do next |
|---|---|---|
| `validating` | The node holds its validator and signs | `seal` |
| `standby` | The node waits to adopt; it signs nothing | `adopt` |
| `sealed` | The node is sealed and nobody took its handover | `take`, `unseal` |
| `taken` | The node is sealed and its handover was taken | `take` again, `unseal`, or stop it |
| `sealIncomplete` | The node stopped in the middle of its seal | `unseal`, then `seal` again |

The call changes nothing. Use it before a step, and after a call whose answer
you did not get. The border is in the answer only when the node keeps a seal.

The answer has a `claim` field only after a chain reorg replaced the claim of
a handover (see "Limits"): `lostAtFinality` on a node that validated and had
to stop, `wonAtFinality` on a node that stood down and that the chain now
gives the validator.

### A node that lost a claim

A new node that took the lanes of a handover and lost the claim signs nothing,
and each start of it is a standby. Its data directory holds the lanes of a
handover that is over. To use that node again:

- **For the same validator, later:** start it again, then do a new handover
  to it. Seal the node
  that holds the validator, take a new document, and call `adopt`. A new
  document has a new claim, and the node adopts as a standby does.
- **For nothing more:** stop it and delete its data directory. Do not start it
  as a normal validator on that directory: it starts as a standby and signs
  nothing, which is safe, and it never validates by itself.

A new node that only got `409` for a document from which it took nothing (the
old node took its validator back first) has nothing to clean: it adopts the
next document with no restart.

### How to check

| Where | Expected |
|---|---|
| Log of the old node | `Validator sealed for a handover` with the border |
| Log of the new node | `Validator adopted`, then `Starting to validate from block` with the border plus one |
| Health of the new node | `up`; `events.delivery` healthy |
| Health of the old node while sealed | `up`: a sealed node reports no stall and is not asked to restart |

### The way back

The old node validates again with one call, **until the new node adopted**.
On the old machine (Docker: see "The way back in Docker"):

```sh
curl -sS -w '\nHTTP %{http_code}\n' -X POST -H "Authorization: Bearer $GENLAYERNODE_NODE_UPGRADE_TOKEN" http://127.0.0.1:9155/admin/handover/unseal
```

The old node has every record on its own disk. It takes its signers back,
reads the events from the block after its border, and continues its open
duties as after a restart. A vote that it committed before the seal is
revealed when its time comes.

| When | What `unseal` does |
|---|---|
| Before `take` | The old node validates again at once. No transaction is sent. |
| After `take`, the new node did not adopt | The old node sends its claim and validates when the claim is 3 blocks deep. The document that was taken is void from then on. |
| After `take`, the new node adopted | `409` "another node adopted this validator". The old node stays sealed and signs nothing. |
| The two calls at the same moment | The chain mines one claim. One node validates, the other gets `409`. |

So you do not need to know if the new node is gone before you call `unseal`:
the answer tells you. On `409` "the chain has not decided the claim of the
lane yet", call `unseal` again.

On `409` "another node adopted this validator", the new node won its claim
and holds the validator. Start the new node if it is down, and call `adopt`
on it again with the same document until it answers `200`. Keep the document
until then. If `adopt` answers `409` "this node is not a standby", read `status` on the new node: `"state":"validating"` with no `claim` field means the adoption is done; with `"claim":"lostAtFinality"`, see "Limits".

**When the new node fails after its adoption,** the handover was complete, and
this is the failure of a normal validator node: start that node again on its
own data directory. It holds every record and validates, with or without
`--upgrade`. Do not go back to the old node: it does not have what the new
node signed.

**When the new node fails before its adoption answered `200`,** choose one:

- `unseal` on the old node. This is the fast way: the old node is running and
  synced.
- Start the new node again, or another standby, and call `adopt` with the same
  document. If you lost the document, call `take` again: it answers the same
  one, until `unseal` is called on the old node. An adoption that failed in a late step can be done again on the same
  node.

The old node can also be the target of a later handover. A node that was
sealed and then adopts its validator back is a normal validator again: the
adoption removes the seal that it kept.

A node that stopped in the middle of its seal starts again with closed
signers. `take` then answers `409` "the seal of this validator is not
complete": call `unseal`, and seal again.

## Answers

| Code | Meaning |
|---|---|
| `200` | The step is done |
| `401` | No token, a wrong token, or the node has no upgrade token |
| `400` | The node is not a validator, or the request is not valid |
| `409` | The node is not in the state the step needs; the reason is in `message` |
| `500` | A fault of the node; the cause is in its log, not in the answer |

| Reason in a `409` | Cause |
|---|---|
| this validator is already sealed | `seal` was called before; go on with `take` |
| this validator is not sealed | `take` or `unseal` before `seal` |
| a seal or an unseal of this validator is in work | Another call is in work on this node; wait, then call again |
| the event router has not routed a block yet | The node just started; wait, then call again |
| the operator key of this node cannot protect a handover document | On `seal`: the seal did not start; the node goes on validating. On `take`: the node is sealed; call `unseal`. The handover needs an operator key in a keystore file |
| another node adopted this validator | `unseal` after the node that took the handover adopted: its claim is on the chain. This node stays sealed |
| the chain has not decided the claim of the lane yet | On `adopt`, or on `unseal` after `take`: the claim is sent and not mined yet. Call again; the node sends no second claim. Check that the operator has gas |
| this node is not a standby | `adopt` on a node not started with `--upgrade`, or that already adopted |
| this standby lost the claim of an earlier handover | `adopt` on a standby that lost a claim before, with the document of a later handover. Start the standby again, then call `adopt` |
| this node is a standby: it has no validator to seal | `seal` was sent to the new node; send it to the old one |
| the seal of this validator is not complete | The node stopped in the middle of its seal; `unseal`, then `seal` again |
| another signer signed on the lane | On `unseal`: another node signs for the validator, or its claim is in the pool. On `adopt`: the old node took its validator back, or another standby adopted. This node signs nothing |
| the seal failed and could not be undone | The node is stopped: it does not validate. Call `unseal` until it answers `200` |
| this node has not synced to the border of the seal | Wait, then `adopt` again with the same document |
| the chain replaced the border block of the seal | A chain reorg during the seal; the old node validates again, call `seal` again |
| the handover document has a version this node does not read | The two versions do not agree on the document format |
| the handover document is for another operator | The new node has another operator key; check its `keystore` |
| the handover document does not open | The file was changed or cut, or another key made it; call `take` again |
| the lane moved past this view | The document is from an earlier handover: the validator has signed on another node since. Do not use it; if this node must take the validator, seal the node that runs it and take a new document |

## Docker

The release `docker-compose.yaml` has two node slots in the Compose project
`genlayer-node`. The validator runs in one of them, the **active slot**. The
new node of a handover runs in the **other slot**, beside it on the same host.
After the handover the other slot is the active slot, so the slots alternate
at each upgrade. A validator that never does a handover uses slot A only.

| | Slot A | Slot B |
|---|---|---|
| Service and container | `genlayer-node` | `genlayer-node-b` |
| Profile | `node` | `node-b` |
| Image tag in `.env` | `NODE_VERSION` | `NODE_VERSION_B` |
| Data directory in `.env` | `NODE_DATA_PATH` | `NODE_DATA_PATH_B` |
| Host RPC and ops ports in `.env` | `NODE_RPC_PORT`, `NODE_OPS_PORT` (9151, 9153) | `NODE_RPC_PORT_B`, `NODE_OPS_PORT_B` (9161, 9163) |
| Start as the new node | `NODE_RUN_ARGS=--upgrade` in `.env` | always (`--upgrade` in the compose file) |

The two slots use the same WebDriver and Docker proxy containers. The admin
server of each node listens inside its container, so no admin port is
published: `handover-call.py`, beside this guide, calls a handover route
inside a container. It reads the upgrade token from the container, so the
token is not on a command line. On an error it prints the HTTP status and the
body (the reasons are in "Answers"), and it exits with a code other than 0.

Use absolute paths for `NODE_DATA_PATH` and `NODE_DATA_PATH_B` in `.env`: the
old and the new release directories then name the same data directories.
Run all the commands below in the directory of the NEW release. First copy
into it, from the directory of the old one: `.env`,
`configs/node/config.yaml` and `configs/node/protocol-manifest.json` (and your
greybox file, if you use one). In the example slot A is active, the data of
slot A is `/srv/genlayer/a` and the data of slot B is `/srv/genlayer/b`.

1. **Take a snapshot of slot A**, which goes on validating:

   ```sh
   OPERATOR_TOKEN="$(sed -n 's/^GENLAYERNODE_NODE_OPERATOR_TOKEN=//p' .env)"
   curl -fsS -X POST -H "Authorization: Bearer $OPERATOR_TOKEN" -H "Content-Type: application/json" \
        --data '{"scope":"genvm"}' http://127.0.0.1:9153/snapshot -o genvm-snapshot.tar.gz
   ```

2. **Put the snapshot and the keystore in the data of slot B.** In `.env`, set
   `NODE_DATA_PATH_B=/srv/genlayer/b`. If `/srv/genlayer/b` holds the data of
   an earlier handover, move it away first. `restore` refuses a directory that
   is not empty, so restore first and copy the keystore after. The node runs
   as uid 10001:

   ```sh
   sudo install -d /srv/genlayer/b
   sudo ./bin/genlayernode snapshot restore genvm-snapshot.tar.gz --datadir /srv/genlayer/b/node
   sudo cp -a /srv/genlayer/a/node/keystore /srv/genlayer/b/node/keystore
   sudo chown -R 10001:10001 /srv/genlayer/b
   rm genvm-snapshot.tar.gz
   ```

   If `restore` prints `this snapshot has no finalized root`, stop: empty
   `/srv/genlayer/b` and take a new snapshot (step 1). If slot A has RPC
   client profiles (`/srv/genlayer/a/node/rpc/clients`), copy them too:
   `sudo cp -a /srv/genlayer/a/node/rpc /srv/genlayer/b/node/rpc`.

3. **Start slot B with the new version, and wait until it is synced.** In
   `.env`, set `NODE_VERSION_B` to the new version. Name the service and add
   `--no-deps`: the command then changes no other container, also not the
   WebDriver that the old node uses.

   ```sh
   docker compose up -d --no-deps genlayer-node-b
   S="$(cat handover-call.py)"
   docker compose exec -T genlayer-node-b python3 -c "$S" status
   curl -s http://127.0.0.1:9163/metrics | grep -E '^genlayer_node_synced(_block)?[ {]'
   curl -s http://127.0.0.1:9153/metrics | grep -E '^genlayer_node_synced_block[ {]'
   ```

   `status` must answer `{"state":"standby"}`. The admin port opens only after
   the start self-test: until then the call fails; call it again. If the log
   (`docker compose logs genlayer-node-b`) has `Starting to validate from
   block`, stop slot B at once with `docker compose stop genlayer-node-b`.

   Slot B is synced when its `genlayer_node_synced` is 1 and its
   `genlayer_node_synced_block` (port 9163) is at most 20 blocks below the one
   of slot A (port 9153), on 3 reads in a row.

4. **Hand over: three calls.** From `seal` to the adoption the validator has
   no signer: do it with no delay.

   ```sh
   umask 077
   S="$(cat handover-call.py)"
   [ -n "$S" ] || { echo "handover-call.py not found: stop here"; false; } &&
   docker compose exec -T genlayer-node   python3 -c "$S" seal &&
   docker compose exec -T genlayer-node   python3 -c "$S" take > handover.json &&
   docker compose exec -T genlayer-node-b python3 -c "$S" adopt < handover.json
   docker compose exec -T genlayer-node-b python3 -c "$S" status
   ```

   `seal` prints the `borderNumber`. `handover-call.py` prints nothing when
   `adopt` succeeds, and exits 0. Then `status` must print
   `"state":"validating"` with no `claim` field. For any other answer of
   `adopt`, use the table in step 4 of "Procedure": run the `adopt` line again
   where it says "call `adopt` again", and read slot A's synced block for the
   10-block limit. Exit code 2 of the `adopt` line is "no answer".

5. **Stop slot A.** Do it **only** when `status` of slot B printed
   `"state":"validating"` with no `claim` field. A stopped container stays
   stopped after a restart of Docker.

   ```sh
   rm handover.json
   docker compose stop genlayer-node
   ```

   Point the monitoring at slot B: in `.env`, set
   `NODE_METRICS_ENDPOINT=host.docker.internal:9163` and
   `NODE_LOGS_PATH=/srv/genlayer/b/node/logs`, then restart Alloy only
   (`docker compose --profile monitoring up -d --no-deps alloy`). Move the RPC
   traffic to port 9161.

Slot B is now the active slot: use `genlayer-node-b` in your commands, for
example `docker compose logs genlayer-node-b`. Slot B logs at each start that
it ignores `--upgrade`: the compose file sets the flag for slot B, and that
warning is expected, because it adopted.

Keep the data directory of slot A until the next upgrade: it holds the seal
of the old node. A start of slot A on it, for example by
`docker compose --profile node up -d`, is a standby that signs nothing.

**The way back in Docker.** Call `unseal` on the old slot (`genlayer-node`, or
`genlayer-node-b` when slot B was the active slot):

```sh
OLD_SLOT=genlayer-node   # genlayer-node-b when slot B was the active slot
S="$(cat handover-call.py)"
[ -n "$S" ] || { echo "handover-call.py not found: stop here"; false; } &&
docker compose exec -T "$OLD_SLOT" python3 -c "$S" unseal
```

When `unseal` exits 0, the old slot validates again: stop slot B
(`docker compose stop genlayer-node-b`) and empty its data directory before a
new attempt. When it answers `409` "another node adopted this validator",
slot B holds the validator: start slot B if it is down, and run the `adopt`
line again with the same file until it exits 0, or `status` prints
`"state":"validating"`.

**The next upgrade** goes from slot B to slot A, with the same steps and the
slots swapped:

1. In `.env`, set `NODE_VERSION` to the new version and
   `NODE_RUN_ARGS=--upgrade` **first**, before slot A gets a keystore.
2. Take a `genvm` snapshot of slot B (ops port 9163). Move the sealed data of
   slot A away, restore the snapshot into the empty data directory of slot A,
   copy the keystore of slot B, then `chown`.
3. `docker compose up -d --no-deps genlayer-node` (with your
   compose files), check `status` = `standby`, and wait until it is synced.
   Start slot A only with `up`, never with `docker compose start` or
   `restart`: a stopped container keeps its old start command, which has no
   `--upgrade`.
4. `seal` and `take` on `genlayer-node-b`, then `adopt` on `genlayer-node`.
5. Check `status` = `validating` on `genlayer-node`, then stop
   `genlayer-node-b`. Point the monitoring back at slot A
   (`NODE_METRICS_ENDPOINT=host.docker.internal:9153`,
   `NODE_LOGS_PATH=/srv/genlayer/a/node/logs`) and the RPC traffic at port
   9151.

`NODE_RUN_ARGS` can stay until the next handover: a node that adopted ignores
it.

**Caution:** never start a slot without `--upgrade` on a data directory that
has the keystore and no seal while the other slot validates. That node
validates at once, and two nodes then sign for one validator.

## For an upgrade controller

A program that upgrades a fleet does the same steps:

1. Set `--upgrade` in the start command of the new instance before its volume
   gets the keystore. Take a `genvm` snapshot of the old instance (`POST /snapshot`
   `{"scope":"genvm"}` on its ops port, with its operator token). Restore it
   into the empty volume of the new instance
   (`genlayernode snapshot restore <archive> --datadir <volume>/node`), then
   copy the `keystore` directory of the old instance into it, and its
   `rpc/clients` directory if it has RPC client profiles. Never use the
   scope `all` or `ops`.
2. Start the new instance with `--upgrade`, the same key material and the same
   upgrade token.
3. Wait until its `genlayer_node_synced` is 1 and its
   `genlayer_node_synced_block` is at most 20 blocks below the synced block of the old
   instance, on 3 reads in a row. A new instance ahead passes; an old instance
   that does not answer never passes.
   Do not use `GET /health` for this.
4. `seal` on the old instance.
5. `take` on the old instance. Hold the document in memory; do not write it to
   a volume or to a log. Give it to one new instance only.
6. `adopt` on the new instance. On `409` "the chain has not decided the claim
   of the lane yet", on `409` "not synced to the border", or on `500`, call
   `adopt` again with the same document, after about 2 seconds. On `409`
   "the handover document does not open", `take` again. Any other answer:
   step 8. Bound the wait in blocks, not seconds: when the old instance's
   synced block is 10 blocks past the border with no `200`, go to step 8.
   On a chain that makes a block only when a transaction comes, a bound in
   seconds can end a handover that is still on its way.
   If `adopt` answers `409` "this node is not a standby", read `status` on the new instance: `"state":"validating"` with no `claim` field means the adoption is done; with `"claim":"lostAtFinality"`, see "Limits".
7. On `200`, check `status` = `validating` on the new instance, then stop
   the old instance.
8. If a step fails before `adopt` answered `200`, `unseal` the old instance.
   On `200` the old instance validates: remove the new one. On `409` "another
   node adopted this validator" the new instance holds the validator: start
   it if it is down, and call `adopt` on it again with the same document until
   it answers `200`. If `adopt` answers `409` "this node is not a standby", read `status` on the new instance: `"state":"validating"` with no `claim` field means the adoption is done; with `"claim":"lostAtFinality"`, see "Limits".

Rules for a controller:

- Read `GET /admin/handover/status` when you do not know the state of an
  instance, for example after a call that timed out.
- The start command of the new instance keeps `--upgrade`: an instance that
  adopted ignores it. Never remove the flag before the instance adopted: an
  instance that never called `adopt` validates at once when it starts without
  `--upgrade`. An instance that was sealed, or that took the lanes of a
  handover and has no won claim, is a standby at each start, with or without
  the flag.
- An instance that adopted and then fails is started again on its own volume.
  It is not replaced by the old instance.
- The operator pays one plain transfer for each adoption, and one more for each `unseal` after a `take`.

A sealed node keeps its health `up`, so a readiness probe does not take it out
of service during the handover. Anything that addresses the validator by an
RPC or ops address must point at the new instance afterwards.

## Full node

A full node signs nothing, so it needs no handover: the old and the new full
node can run at the same time. For a full node, an upgrade with no downtime
means that the RPC traffic moves to the new node only when it is synced and
healthy, and that the old node stops only after that.

1. On the old node, take a GenVM snapshot. The call needs
   `GENLAYERNODE_NODE_OPERATOR_TOKEN` of that node. The node reads the
   snapshot from a completed checkpoint, so it does not stop:

   ```sh
   curl -sS -X POST -H "Authorization: Bearer $OPERATOR_TOKEN" -H "Content-Type: application/json" \
        --data '{"scope":"genvm"}' http://127.0.0.1:9153/snapshot -o genvm-snapshot.tar.gz
   ```

   Use the `genvm` scope only. The `all` and `ops` scopes hold the records of
   one node and must not go to another node.

2. Restore the snapshot into the empty data directory of the new node:

   ```sh
   ./bin/genlayernode snapshot restore genvm-snapshot.tar.gz --datadir /var/lib/genlayer/new
   ```

   If the old node has RPC client profiles (`<datadir>/rpc/clients`), copy that
   directory into the new data directory with its modes (`cp -a`). The snapshot
   does not hold them, and without them every client that sends a key gets
   `401` from the new node.

3. Start the new node with a config overlay that sets `datadir` to that
   directory, and with its own RPC, ops and admin ports when it is on the
   same host. It syncs from the block of the snapshot.
4. Wait until the new node is synced: on its ops port, `GET /metrics` shows
   `genlayer_node_synced` 1, and `genlayer_node_synced_block` is at most 20 blocks below the
   synced block of the old node, on 3 reads in a row. Keep the block check: a node whose head feed
   stopped can also show `genlayer_node_synced` 1.
5. Move the RPC traffic to the new node.
6. Stop the old node.

`GET /health` is a liveness signal, not a signal that the node is ready for
traffic: a node that is still far behind answers `200`, and `chain.sync` is
healthy while its synced block advances. Do not use it to decide when to move
the traffic.

For a pod, this is a rolling update with `maxUnavailable: 0`, with a readiness
probe on `/metrics`, not `/health`, that checks `genlayer_node_synced` and the
synced block against the old pod: the old pod stops only after the new pod is
synced. A start of the new node from an empty
data directory also works, but it syncs from genesis first, which takes far
longer. The
[`/snapshot` reference](https://docs.genlayer.com/api-references/genlayer-node/ops/snapshot)
describes the snapshot and the restore.

## Limits

- The validator has no signer for the quiet time of the seal (default 2
  seconds), plus the two calls, plus the time the chain needs to mine the
  claim of the new node and 3 more blocks, plus the 3 seconds a won claim must
  hold. So the time is set by the blocks of the chain: seconds on a chain
  with traffic, and some minutes on a chain that makes a block only when a
  transaction comes. A new duty comes only in a block. A duty already open at the seal is
  missed if its window ends before the adoption.
- The 3 blocks are not finality: the chain finalizes a block minutes after it
  is made, and a validator with no signer for minutes misses its duties. So a
  node validates on the 3 blocks, and it does not stop there. It reads its
  claim again every second at that depth, and one last time when the chain
  has finalized the block of the claim. On a chain that reports no finalized
  block, the check ends when the claim is 64 blocks deep. A node does not
  validate when it cannot keep its claim for these reads: `adopt` or `unseal`
  then answers `500`, and the same call again goes on.
- A chain reorg deeper than 3 blocks can replace a won claim with the claim of
  the other node. The node that validates then reads its claim as lost. It
  stops its signers at once, writes an `ERROR` line that names the validator,
  the nonce and the two blocks, and is a standby at each later start. Its
  status has `"claim":"lostAtFinality"`. It stops after two reads that agree,
  one second apart. The other node waits 3 seconds after it reads its own
  claim as won, so it starts after the first one stopped.
- That order has a margin of one second. Two nodes can sign together only if,
  for longer than that margin, the node that validates cannot read the current
  chain: its chain endpoint shows another chain than the endpoint of the other
  node, or its reads of the claim fail or are slow. A read that fails does not
  stop the node, because a short fault of the endpoint must not stop a
  validator. The two nodes read the head from the chain for these reads, not
  from their own header feeds, so a late feed does not matter.
- The node that stood down, and whose claim the chain now has, does not start
  by itself, because the other node can still sign for some seconds. It
  writes an `ERROR` line, and its status has `"claim":"wonAtFinality"`. Call
  `adopt` (new node, with the same document) or `unseal` (old node) on it
  again: the claim reads as won, and it validates. Its signers read their
  lanes again from the chain, because the other node signed in between. While
  the chain holds a transaction of the other node in its pool, the call
  answers `500` and changes nothing: do the same call again. This node does
  not have the private records of the duties the other node did in between,
  so it can miss the reveal of a vote the other node committed.
- The two states `lostAtFinality` and `wonAtFinality` need two claims: an
  `adopt` on the new node and an `unseal` on the old node after `take`. A
  handover with no `unseal` after `take` has one claim, and a reorg cannot
  give the validator to another node.
- A contract execution that runs on the old node at the seal is cancelled, and
  the new node runs it again. For long executions give the seal more time
  (maximum 120 seconds): in step 4, replace the `seal` line with this one, and
  do not call `seal` before it. Docker:
  `docker compose exec -T <old slot> python3 -c "$S" seal --quiet-seconds 60`.

  ```sh
  curl -sS -w '\nHTTP %{http_code}\n' -X POST -H "Authorization: Bearer $GENLAYERNODE_NODE_UPGRADE_TOKEN" -H "Content-Type: application/json" \
       --data '{"quietSeconds": 60}' http://127.0.0.1:9155/admin/handover/seal
  ```
- A node that was sealed must not be rolled back to a node version without the
  handover on the same data directory: that version does not read the ledger
  of a sealed node.
