#!/usr/bin/env bash
#
# Lets only Cloudflare's published IP ranges reach ports 80 and 443 of the prod EC2 instance
# ("只接受經過 Cloudflare 的連線" in docs/specs/architecture.md). Run it on a machine with AWS
# CLI credentials that can manage EC2, when setting up the instance and whenever Cloudflare
# changes its ranges. It allows every range before it revokes any other rule of the two
# ports, so that Cloudflare keeps reaching the instance while it runs, and it stops before
# changing anything if it cannot read the ranges.
#
# The EC2 instance of leechai.app shares the security group, so every rule this script
# changes applies to that instance too. That instance also takes requests only through
# Cloudflare.

set -euo pipefail

readonly REGION="ap-southeast-1"
readonly INSTANCE_ID="i-02a7bfc9bb4c847fa"
readonly PORTS=(80 443)

get_rules() {
    local port="$1"
    aws ec2 describe-security-group-rules --region "$REGION" \
        --filters "Name=group-id,Values=$group_id" \
        --query "SecurityGroupRules[?!IsEgress && IpProtocol=='tcp' && FromPort==\`$port\` && ToPort==\`$port\`].[SecurityGroupRuleId, CidrIpv4 || CidrIpv6]" \
        --output text
}

get_wide_rules() {
    local port="$1"
    aws ec2 describe-security-group-rules --region "$REGION" \
        --filters "Name=group-id,Values=$group_id" \
        --query "SecurityGroupRules[?!IsEgress && (IpProtocol=='-1' || (FromPort!=ToPort && FromPort<=\`$port\` && ToPort>=\`$port\`))].[SecurityGroupRuleId, IpProtocol, FromPort, ToPort, CidrIpv4 || CidrIpv6]" \
        --output text
}

allow() {
    local port="$1" ranges_key="$2" cidr_key="$3" cidr="$4"
    aws ec2 authorize-security-group-ingress --region "$REGION" --group-id "$group_id" \
        --ip-permissions "IpProtocol=tcp,FromPort=$port,ToPort=$port,$ranges_key=[{$cidr_key=$cidr,Description=Cloudflare}]" \
        >/dev/null
    echo "Allowed $cidr on port $port."
}

group_id="$(aws ec2 describe-instances --region "$REGION" --instance-ids "$INSTANCE_ID" \
    --query 'Reservations[0].Instances[0].SecurityGroups[].GroupId' --output text)"
# With a second group, the instance takes whatever either group allows.
if [[ -z "$group_id" || "$group_id" == *[[:space:]]* ]]; then
    echo "Expected one security group on $INSTANCE_ID, found: '$group_id'." >&2
    exit 1
fi

for port in "${PORTS[@]}"; do
    wide_rules="$(get_wide_rules "$port")"
    # Such a rule may also open other ports that leechai.app needs, so it is left to the
    # developer.
    if [[ -n "$wide_rules" ]]; then
        printf "These rules open port %s beyond what this script manages:\n%s\n" \
            "$port" "$wide_rules" >&2
        exit 1
    fi
done

ipv4_ranges="$(curl -fsS https://www.cloudflare.com/ips-v4)"
ipv6_ranges="$(curl -fsS https://www.cloudflare.com/ips-v6)"
if [[ -z "$ipv4_ranges" || -z "$ipv6_ranges" ]]; then
    echo "Cloudflare returned an empty list of IP ranges." >&2
    exit 1
fi

for port in "${PORTS[@]}"; do
    allowed_cidrs="$(get_rules "$port" | cut -f2)"
    for cidr in $ipv4_ranges; do
        grep -qxF "$cidr" <<<"$allowed_cidrs" || allow "$port" IpRanges CidrIp "$cidr"
    done
    for cidr in $ipv6_ranges; do
        grep -qxF "$cidr" <<<"$allowed_cidrs" || allow "$port" Ipv6Ranges CidrIpv6 "$cidr"
    done
done

for port in "${PORTS[@]}"; do
    rules="$(get_rules "$port")"
    if [[ -z "$rules" ]]; then
        continue
    fi
    while read -r rule_id cidr; do
        if ! grep -qxF "$cidr" <<<"$ipv4_ranges"$'\n'"$ipv6_ranges"; then
            aws ec2 revoke-security-group-ingress --region "$REGION" --group-id "$group_id" \
                --security-group-rule-ids "$rule_id" >/dev/null
            echo "Revoked $cidr on port $port."
        fi
    done <<<"$rules"
done
