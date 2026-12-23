#!/bin/sh
# 自動デプロイの用意をする（README の「GitHub Actions での自動デプロイ」）
# ロールのスタック web-games-github-deploy を作り、ロールの ARN を Secret の AWS_DEPLOY_ROLE_ARN に入れる
# 先に OIDC プロバイダ（スタック netplay-github-oidc）が要る。IAM を作るので、ユーザーが自分で実行する
#
# 使い方: scripts/setup-github-deploy.sh <プロフィール>
set -eu

if [ $# -ne 1 ]; then
    echo "使い方: $0 <プロフィール>" >&2
    exit 1
fi

profile=$1
repo=123yoshidandy/asobiba
stack=web-games-github-deploy
region=ap-northeast-1
template="$(cd "$(dirname "$0")/.." && pwd)/template/github-deploy.yaml"

echo "== ロールのスタック（$stack）"
aws cloudformation deploy \
    --template-file "$template" \
    --stack-name "$stack" \
    --capabilities CAPABILITY_NAMED_IAM \
    --parameter-overrides GameName=web-games RepositoryName=asobiba \
    --no-fail-on-empty-changeset \
    --region "$region" --profile "$profile"

echo "== Secret（AWS_DEPLOY_ROLE_ARN）"
arn=$(aws cloudformation describe-stacks --stack-name "$stack" \
    --query "Stacks[0].Outputs[?OutputKey=='RoleArn'].OutputValue" --output text \
    --region "$region" --profile "$profile")
gh secret set AWS_DEPLOY_ROLE_ARN --repo "$repo" --body "$arn"

echo "完了: $stack"
