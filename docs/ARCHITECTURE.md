# Question 1:

## System Components

```mermaid
flowchart LR
    U["Signed-in browser"] --> N["Next.js on host: pages and server routes"]
    G["Anonymous browser"] --> L["Public link page and preview route"]
    L --> P["Server access checks"]
    N --> P
    P --> M[("MongoDB: users, documents, grants, links")]
    P -->|Authorized file reads and writes| S[("SeaweedFS: private version objects")]
    W["Host cleanup task"] --> M
    W --> S
    subgraph Compose["Docker Compose: persistent local volumes"]
        M
        S
    end
```

## Flow Diagram


```mermaid
sequenceDiagram
    participant C as Browser
    participant N as Next.js
    participant M as MongoDB
    participant S as SeaweedFS
    C->>N: Upload a version
    N->>M: Check role, grants, membership and document state
    N->>M: Record pending upload with a fresh object key
    N->>S: Store validated bytes at that key
    N->>M: Recheck current authorization at finalization
    alt Still authorized and document active
        N->>M: Atomically append metadata and complete pending job
        N-->>C: Committed version
    else Access lost, document trashed or commit failed
        N-->>C: Upload not accepted, or retryable error
        Note over M,S: Reconcile pending job before removing unreferenced bytes
    end
```


## Trash and anonymous links

```mermaid
stateDiagram-v2
    [*] --> Active
    Active --> Trashed: Owner or admin deletes
    Trashed --> Active: Restore before seven days
    Trashed --> Purged: Permanent delete or seven days elapsed
    Purged --> [*]
```



## Question 2 

**Describe your data model. What do you store, where, and why did you shape it this way?
How do you find the documents a given person may see, and how does that stay fast as the
number of documents grows?**

-> I'll store the file related information in the MongoDB, so the mongo will be the source of truth for api. It will not worry about object storage. Here I'm using seaweed as object storage, the seaweed has the s3 compatible API. I've kept the seaweed from the start of the design because we can utilize its s3 compatible API to build the code to support S3 or S3 like object storage systems.

**When the app grows, we don't have to make changes to the object storage implementation.**

How do I find the documents -- I'll look into the mongodb for files information, I don't have to query/search through the objects to find the files name, size and timestamps.

How does that stay fast as the number of documents grow - as the traffic grows we could use db scaling methodologies like sharding and since the object storage is already decoupled from server, we can have S3 bucket at different regions. (Synicng between the replicas is a different problem and will needs its own time!)

## Question 3

**Explain how you decide, for every request, whether someone is allowed to do something.
Where does this logic live, and how do you make sure no route can forget it?**

following is the flow:

```
API request
 ├─ Public preview → Check link token, expiry, revocation,
        │                    and document state → Serve only the linked version
        │
        └─ Protected request → Validate session cookie
                                       ↓
                              Load current role and groups from MongoDB
                                       ↓
                              Can you see this document?
                                       ↓
                              Can you perform this action?
                                       ↓
                              Allow or deny
```

we could have had a middleware for authorisation of all requests.


## Question 4

**Describe the full life of a temporary link: creation, use, expiry, early ending, and what the
recipient can and cannot do. What could go wrong, and what did you decide to accept?**

- Creation can be done by either the admin or the owner, editor and viewer can't create temprory links
- Usage is allowed for non logged in users, anybody with the link can view the file content but they can't download (no direct option for download, since it is displayed on the users screen, they can do other stuff like taking screenshot or screen recording which we don't have control over); What we have control over is real-time revoking. If admin or owner revokes the link, the opened file will disappear near realtime. **It uses http polling (simple implementation due to assessment time contraints)**
- Accept - we have no complete control over how the file is viewed when shared with anonymous link, and also who opens so it is something we have to accept as a design decision..

## Question 5

**Describe the full life of a deleted document, including what happens to its files, versions,
sharing, and links**

- Deleted document goes to trash and stays there for 7 days, an admin or owner can delete the file permanently.

- versions - the link is specific to the file version that was present while creating the link, new version won't be showed to user automatically. This is kept this way so having an anonymous link for a viewer doesn't mean he has access every version that is added or removed.

- sharing - the link will be made visibility to false when the file is deleted (not removed); The link will re-activate if the file is restored. If the file is permanently deleted from trash, then the link will also be deactivated forever.


## Question 6 

**Explain how role and group changes are felt by people who are already signed in.**

Effects won't be visible to the signed in user instantly, but they will take affect on the next call. 
Real-time permission enforcement may take some time to implement so kept it as later improvisation.

## Question 7 

**Describe what can go wrong when something fails halfway through an operation such as an
upload, a new version or a permanent delete, and how your design copes.**

Upload:           record cleanup job → store bytes → commit version
Permanent delete: remove access + queue deletion → worker removes bytes

Cleanup runs separately with `pnpm cleanup --watch`

This is how the flow goes:
```
Expired trash / abandoned upload / permanent delete
                        ↓
                Cleanup job is due
                        ↓
          Does a saved version use this object?
             Yes → keep it     No → delete it
                        ↓
                   Clear the job
```

## Question 8:

**Describe how you would run this on AWS for real use: where files and data live, how
downloads are kept private, how secrets are handled, and how it is deployed.**

Deployment of Nextjs app - EC2 with Elastic IP
Object storage goes into - S3 bucket
Download - using pre-signed URL generation and passing to frontend
Secrets - can be stored in aws secret manager
Deployment - using CI/CD - CI will have github actions that build the nextjs app, run tests, run code scans, dockerise and push to docker hub, and CD - will be using SSH or using tool lik argoCD

## Question 9:

**What would stop working if the application ran as several copies behind a load balancer, and
how would you fix each problem?**

I can't think of anything that might stop working instantly as far as the ci/cd is properly setup. One major issue might come up at data automicity and auth session synchronisation between multiple copies. Because the loadbalancer might send a request copy A and second request copy B

## Question 10: 
**What did you deliberately leave out, and what would you build next?**

- ownership transfering
- files hashes for versioning, if new file has is same, we don't have to replace the object or even have the new file stored in object storage
- Demotion of admins
- SSE or Websocket for revoking the permission


