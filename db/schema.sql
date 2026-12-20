create table app_user(
    id uuid primary key default gen_random_uuid(), 
    email text unique not null, 
    pass text not null
    );


create table org(
    id uuid primary key default gen_random_uuid(), 
    parent_id uuid references org(id), 
    type text not null check(type in('group','house')), 
    name text not null
    );


create table membership(
    user_id uuid references app_user(id), 
    org_id uuid references org(id), 
    role text not null check(role in('owner','admin','member','viewer')), 
    rimary key(user_id,org_id)
    );


create table org_link(
    id uuid primary key default gen_random_uuid(), 
    org_id uuid not null references org(id), 
    viewer_org_id uuid not null references org(id), 
    share_revenue bool not null, 
    share_costs bool not null, 
    share_net bool not null, 
    unique(org_id,viewer_org_id)
    );


create table account(
    id uuid primary key default gen_random_uuid(), 
    org_id uuid not null references org(id), 
    wner_id uuid references app_user(id), 
    name text not null, 
    sharing text not null check(sharing in('private','summary','shared'))
    );


create table txn(
    id uuid primary key default gen_random_uuid(), 
    account_id uuid not null references account(id), 
    date date not null, amount numeric(14,2) not null check(amount>0), 
    direction text not null check(direction in('in','out')), 
    kind text not null check(kind in('normal','transfer','interhouse')), 
    counter_org_id uuid references org(id), 
    category text, description text
    );
